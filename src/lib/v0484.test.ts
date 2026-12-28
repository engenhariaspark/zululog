// @ts-nocheck: os testes entram em campos privados
/** 0.48.4: correções da auditoria da 0.48.3. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  const s = { ls: m, reload: 0, answer: false, asked: [] as string[], inv: async (_c, _a): Promise<any> => undefined, check: async (): Promise<any> => null };
  Object.assign(globalThis, {
    localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) },
    location: { reload: () => void s.reload++ },
  });
  return s;
});
vi.mock('./native', () => ({ invoke: (c, a) => h.inv(c, a), listen: async () => () => {} }));
vi.mock('./ask.svelte', async (o) => ({ ...(await o()), ask: async (t) => (h.asked.push(t), h.answer) }));
vi.mock('./store', async (o) => ({ ...(await o()), isTauri: () => true }));
vi.mock('./nethttp', async (o) => ({ ...(await o()), httpGo: async () => { throw new Error('sem rede'); } }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: () => h.check() }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => {} }));
import { app } from './app.svelte';
import { emptyStation } from './settings';
import { updater } from './update.svelte';

const Q = (x = {}) => ({ call: 'K1ABC', start: '2026-12-24T12:00:05Z', band: '20m', mode: 'CW', extra: {}, ...x });
const S = (call, grid) => ({ ...emptyStation, call, grid });
const HOME = S('PR8EP', 'GI75su');
const PORT = S('PR8EP/P', 'GG87aa');
const tick = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const type = (c) => { app.setCall(c); app.byHand = c; };
let n = 0;
beforeEach(() => {
  vi.restoreAllMocks();
  h.ls.clear();
  Object.assign(h, { reload: 0, answer: false, asked: [], inv: async () => undefined, check: async () => null });
  app.store = { add: async (q) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined };
  Object.assign(app, { dbOpen: true, log: [], parked: [], station: { ...HOME }, logFile: '' });
  app.profiles = { active: 'a', list: [{ id: 'a', name: 'Casa', station: HOME, lotwLocation: '' }, { id: 'b', name: 'Portátil', station: PORT, lotwLocation: '' }] };
  app.clearDraft();
  app.setCall('');
  Object.assign(updater, { progress: null, pending: null, latest: null, skipped: '', error: '' });
});

import cty from '../data/cty.csv?raw';
import { importPlan } from './adif';
import { vault } from './vault';
import { CtyDb } from './dxcc';
import * as net from './nethttp';

const defer = () => { let go; const p = new Promise((r) => (go = r)); return { p, go }; };
const ft8 = (x = {}) => Object.entries({ CALL: 'K1ABC', QSO_DATE: '20261224', TIME_ON: '120005', BAND: '20M', MODE: 'FT8', ...x }).map(([k, v]) => `<${k}:${v.length}>${v}`).join('') + '<EOR>';

const at = (s, x = {}) => Q({ start: `2026-12-24T12:00:${s}Z`, ...x });
const perms = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => perms([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));
const plan = (log, l) => { const p = importPlan(log, l); return JSON.stringify([p.fresh, p.named, p.sat, p.near, p.ambiguous].map((x) => x.map((q) => [q.id, q.start, q.mode, q.name, q.extra.SAT_NAME]).sort()).concat(p.dups)); };
const LINES = cty.trim().split(/\r?\n/);

it('B02: dois satélites para o mesmo QSO do log: ele não muda, e o operador decide', () => {
  const S = (n, s = '05') => at(s, { extra: { PROP_MODE: 'SAT', SAT_NAME: n } });
  for (const l of perms([S('AO-91'), S('SO-50', '08')])) {
    const p = importPlan([at('05', { id: 1 })], l);
    expect([p.sat.length, p.fresh.length, p.ambiguous.length, p.dups]).toEqual([0, 0, 2, 0]);
  }
  // o mesmo satélite escrito de dois jeitos não é disputa, e um já preenchido também não
  expect(importPlan([at('05', { id: 1 })], [S('AO-91'), S('AO91')]).sat).toHaveLength(1);
});
it('B03: a ordem do arquivo não muda nada: nem os avisos, nem o nome que fica', () => {
  const l = [at('16', { mode: 'DATA', name: 'A' }), at('05', { mode: 'FT8', name: 'B' }), at('16', { mode: 'FT8', name: 'C' }), at('16', { mode: 'FT8', name: 'D', grid: 'FN42' })];
  for (const log of [[], [at('10', { id: 1, mode: 'DATA' })], [at('16', { id: 1, mode: 'FT8' })]]) expect(new Set(perms(l).map((x) => plan(log, x))).size).toBe(1);
});
it('B08: aviso também quando há dois candidatos no mesmo minuto', async () => {
  app.log = [at('05', { id: 1, mode: 'FT8' }), at('10', { id: 2, mode: 'FT8' })];
  const say = vi.spyOn(app, 'notify');
  app.queueExternal('N1MM', ft8({ TIME_ON: '120045' }));
  app.queueExternal('N1MM', ft8({ TIME_ON: '120010' }));
  await app.settled();
  expect([app.log.length, say.mock.calls.length]).toEqual([2, 1]);
});
it('B04/B05: base estragada é recusada depressa; a verdadeira passa', async () => {
  const edit = (i, f) => LINES.map((l, k) => (k === i ? f(l) : l)).join('\n');
  const good = CtyDb.parse(cty);
  expect([good.sane, good.bad, good.size, good.covers(good), CtyDb.parse('\uFEFF' + cty).sane]).toEqual([true, 0, 346, true, true]);
  const bad = {
    'DXCC com letra na 1ª': edit(0, (l) => l.replace(',246,', ',garbage,')),
    'DXCC com letra na 2ª': edit(1, (l) => l.replace(',247,', ',garbage,')),
    'sem aliases': edit(0, (l) => l.split(',').slice(0, 9).join(',') + ',;'),
    'alias em dois países': edit(0, (l) => l.replace(/;$/, ' =ZZ9ZZ;')).split('\n').map((l, k) => (k === 1 ? l.replace(/;$/, ' =ZZ9ZZ;') : l)).join('\n'),
    'cortado': cty.slice(0, cty.length * 0.99),
    'página de erro': '<!DOCTYPE html>\n<html>' + '<p style="a:b">erro: tente, de novo; já</p>\n'.repeat(9000),
    'planilha qualquer': 'a,b,c,d,e,f,g,h,i,j,k\n' + '1,2,3,4,5,6,7,8,9,10,11\n'.repeat(20000),
    'texto sem separador': 'x'.repeat(400000),
  };
  for (const [name, text] of Object.entries(bad)) {
    vi.spyOn(net, 'httpGo').mockResolvedValue({ ok: true, status: 200, text });
    app.cty = good;
    const t0 = performance.now();
    await app.updateCty(true);
    expect([name, app.cty === good, performance.now() - t0 < 1500]).toEqual([name, true, true]);
  }
});
it('B06: outro QSO com o mesmo indicativo durante o download pergunta de novo; o mesmo, não', async () => {
  for (const other of [true, false]) {
    let installed = 0;
    const d = defer();
    Object.assign(h, { answer: true, asked: [] });
    Object.assign(updater, { progress: null, latest: { version: '9.9.9', url: 'x', auto: true }, pending: { version: '9.9.9', download: () => d.p, install: async () => void installed++ } });
    vi.spyOn(app, 'backupBefore').mockResolvedValue(undefined);
    app.clearDraft();
    app.setCall('');
    type('K1ABC');
    const p = updater.install();
    await tick();
    expect(h.asked).toHaveLength(1);
    if (other) {
      h.answer = false;
      app.setCall('');
      type('K1ABC');
    } else app.draft.comment = 'mais um pouco';
    d.go();
    await p;
    expect([other, h.asked.length, installed]).toEqual([other, other ? 2 : 1, other ? 0 : 1]);
  }
});
it('B07: se nem a marca de apagada pôde ser guardada, o aviso diz que a senha pode voltar', async () => {
  const K = 'zululog.lookup';
  h.inv = async (c) => { if (c === 'cofre_gravar') throw new Error('ipc'); return { 'lookup.password': 'velha' }; };
  h.ls.set(K, '{"password":""}');
  const v = new vault.constructor();
  await v.open();
  const set = localStorage.setItem;
  localStorage.setItem = (k, x) => { if (k.includes('cofre')) throw new Error('cheio'); set(k, x); };
  v.save(K, { password: '' });
  await v.settled();
  localStorage.setItem = set;
  expect(v.problem).toBe('volta');
});
