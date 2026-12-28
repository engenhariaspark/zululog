// @ts-nocheck: os testes entram em campos privados
/** 0.48.3: correções da auditoria da 0.48.2. */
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
const SAT = { PROP_MODE: 'SAT', SAT_NAME: 'AO-91' };

it('A01: o satélite de um contato 40 s depois não vai para o do log; o do mesmo horário vai', () => {
  const run = (s) => importPlan([at('05', { id: 1 })], [at(s, { extra: SAT })]);
  expect([run('45').sat.length, run('45').near.length, run('45').dups, run('45').fresh.length]).toEqual([0, 1, 0, 0]);
  expect([run('09').sat.length, run('09').near.length]).toEqual([1, 0]);
});
it('A02: a ordem do arquivo não muda o resultado', () => {
  const L = ['05', '16', '45'];
  for (const o of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const p = importPlan([at('05', { id: 1, mode: 'DATA' })], o.map((i) => at(L[i], { mode: 'FT8' })));
    expect([o.join(), p.named.map((q) => q.start.slice(17, 19)), p.near.map((q) => q.start.slice(17, 19)).sort(), p.dups, p.fresh.length]).toEqual([o.join(), ['05'], ['16', '45'], 0, 0]);
  }
});
it('A07: QSO de outro programa longe nos segundos: avisa uma vez e não mistura os campos', async () => {
  app.queueExternal('N1MM', ft8());
  await app.settled();
  const say = vi.spyOn(app, 'notify');
  for (let i = 0; i < 2; i++) app.queueExternal('N1MM', ft8({ TIME_ON: '120045', NAME: 'Bob' }));
  await app.settled();
  expect([app.log.length, app.log[0].name, say.mock.calls.length]).toEqual([1, undefined, 1]);
  expect(say.mock.calls[0][0]).toContain('12:00:45');
  app.queueExternal('N1MM', ft8({ TIME_ON: '120009', NAME: 'Ana' }));
  await app.settled();
  expect([app.log.length, app.log[0].name, say.mock.calls.length]).toEqual([1, 'Ana', 1]);
});
it('A04: coordenada de alias, número DXCC impossível ou repetido reprovam a base; a verdadeira passa', () => {
  const L = cty.trim().split(/\r?\n/);
  const first = (f) => CtyDb.parse([f(L[0]), ...L.slice(1)].join('\n')).sane;
  expect(first((l) => l)).toBe(true);
  for (const f of [(l) => l.replace(/;$/, ' =ZZ9ZZ<999/999>;'), (l) => l.replace(',246,', ',99999,'), (l) => l.replace(',246,', ',247,')]) expect(first(f)).toBe(false);
});
it('A05: a resposta de uma busca antiga não desfaz a mais nova', async () => {
  h.ls.set('zululog.update.last', String(Date.now() - 1000));
  h.ls.set('zululog.update.latest', JSON.stringify({ version: '9.44.0', url: 'x' }));
  for (const late of [(d) => d.go(null), (d) => d.go({ version: '9.44.0' })]) {
    const d = defer();
    h.check = () => d.p;
    const a = updater.check();
    await tick();
    h.check = async () => ({ version: '9.45.0' });
    await updater.check(true);
    late(d);
    await a;
    expect([updater.latest.version, updater.pending.version, updater.checking]).toEqual(['9.45.0', '9.45.0', false]);
    h.ls.set('zululog.update.latest', JSON.stringify({ version: '9.44.0', url: 'x' }));
  }
});
it('A06: senha apagada que o cofre não apagou não volta ao reabrir, e a próxima abertura tenta de novo', async () => {
  const K = 'zululog.lookup';
  const box = { 'lookup.password': 'velha' };
  let fail = true;
  h.inv = async (c, a) => {
    if (c !== 'cofre_gravar') return { ...box };
    if (fail) throw new Error('ipc');
    if (a.valor) box[a.nome] = a.valor;
    else delete box[a.nome];
  };
  const make = async () => { const v = new vault.constructor(); await v.open(); return v; };
  const pass = (v) => v.fill(K, { password: '' }).password;
  h.ls.set(K, '{"password":""}');
  const a = await make();
  expect(pass(a)).toBe('velha');
  a.save(K, { password: '' });
  await a.settled();
  expect([a.problem, pass(await make())]).toEqual(['apagar', '']);
  expect([...h.ls.values()].join()).not.toContain('velha');
  fail = false;
  const c = await make();
  expect([pass(c), c.problem, box]).toEqual(['', '', {}]);
  c.save(K, { password: 'nova' });
  await c.settled();
  expect(pass(await make())).toBe('nova');
});
