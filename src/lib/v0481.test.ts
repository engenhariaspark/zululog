// @ts-nocheck: os testes entram em campos privados
/** 0.48.1: correções da auditoria da 0.48.0. */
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
import { otherCall } from './qsoentry';
import { CtyDb } from './dxcc';
import * as net from './nethttp';

const defer = () => { let go; const p = new Promise((r) => (go = r)); return { p, go }; };
const ft8 = (x = {}) => Object.entries({ CALL: 'K1ABC', QSO_DATE: '20261224', TIME_ON: '120005', BAND: '20M', MODE: 'FT8', ...x }).map(([k, v]) => `<${k}:${v.length}>${v}`).join('') + '<EOR>';

const D = (x = {}) => Q({ id: 900, mode: 'DATA', ...x });

it('FT8 e FT4 juntos para um DATA só: ele fica, os dois entram à parte, em qualquer ordem, com aviso', async () => {
  for (const o of [['FT8', 'FT4'], ['FT4', 'FT8']]) {
    app.log = [D()];
    const say = vi.spyOn(app, 'notify');
    app.queueExternal('N1MM', o.map((MODE) => ft8({ MODE })).join(''));
    await app.settled();
    expect(app.log.map((q) => q.mode).sort()).toEqual(['DATA', 'FT4', 'FT8']);
    expect(say.mock.calls.filter((c) => String(c[0]).includes('DATA'))).toHaveLength(1);
    say.mockRestore();
  }
});
it('o mesmo QSO repetido no ADIF não é rival: dá o modo ao DATA, com histórico', async () => {
  app.log = [D()];
  const up = vi.spyOn(app.store, 'update');
  app.queueExternal('N1MM', ft8() + ft8());
  await app.settled();
  expect(app.log.map((q) => [q.id, q.mode])).toEqual([[900, 'FT8']]);
  expect(up.mock.calls[0][1]).not.toBe(false);
});
it('DATA com outro segundo: até 15 s é o mesmo; mais que isso não é renomeado, na importação e ao vivo', async () => {
  for (const [s, same] of [['09', true], ['20', true], ['21', false], ['45', false]]) {
    const p = importPlan([D()], [Q({ mode: 'FT8', start: `2026-12-24T12:00:${s}Z` })]);
    expect([s, p.named.length, p.near.length, p.fresh.length, p.dups]).toEqual([s, same ? 1 : 0, same ? 0 : 1, 0, 0]);
    app.log = [D()];
    app.queueExternal('N1MM', ft8({ TIME_ON: '1200' + s }));
    await app.settled();
    expect([s, app.log.length, app.log.find((q) => q.id === 900).mode]).toEqual([s, same ? 1 : 2, same ? 'FT8' : 'DATA']);
  }
});
it('indicativo colado que começa igual é outra estação; correção não é', () => {
  for (const [a, b] of [['PY2ABC', 'PY5XYZ'], ['PY2ABC', 'PY2XYZ'], ['K1AAA', 'K1ZZZ']]) expect(otherCall(a, b), a + b).toBe(true);
  for (const [a, b] of [['PY2ABC', 'PY2ACB'], ['PY2ABC', 'PY2ABD'], ['PY2ABC', 'PY2ABC/P'], ['PY2ABC', 'PY2'], ['PY2ABC', 'PY2ABC']]) expect(otherCall(a, b), a + b).toBe(false);
  type('PY2ABC');
  app.keepStation();
  app.station = { ...PORT };
  app.setCall('PY5XYZ');
  expect(app.draftStation).toBeNull();
});
it('atualização: o instalador de outra versão não fica no lugar da anunciada', async () => {
  updater.pending = { version: '9.44.0' };
  h.ls.set('zululog.update.last', String(Date.now() - 1000));
  h.ls.set('zululog.update.latest', JSON.stringify({ version: '9.45.0', url: 'x' }));
  const d = defer();
  h.check = () => d.p;
  const c = updater.check();
  await tick();
  expect([updater.latest.version, updater.pending]).toEqual(['9.45.0', null]);
  d.go({ version: '9.45.0' });
  await c;
  expect(updater.pending.version).toBe('9.45.0');
});
it('base de países: zona impossível ou país repetido não troca a boa; a verdadeira passa', async () => {
  const L = cty.trim().split(/\r?\n/);
  const zone = L.map((l) => l.split(',').map((c, i) => (i === 4 ? '99' : c)).join(',')).join('\n');
  for (const [text, ok] of [[cty, true], [zone, false], [[...L, L[0]].join('\n'), false]]) {
    vi.spyOn(net, 'httpGo').mockResolvedValue({ ok: true, status: 200, text });
    const old = (app.cty = new CtyDb());
    await app.updateCty(true);
    expect(app.cty !== old).toBe(ok);
  }
});
