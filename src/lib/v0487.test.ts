// @ts-nocheck: os testes entram em campos privados
/** 0.48.7: correções da vistoria da 0.48.6. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  const s = { ls: m, full: '', close: null, asked: [] as string[], during: (_n) => true, inv: async (_c, _a): Promise<any> => undefined };
  Object.assign(globalThis, {
    localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (s.full && k.includes(s.full)) throw new Error('cheio'); m.set(k, v); }, removeItem: (k) => void m.delete(k) },
    location: { reload: () => {} },
  });
  return s;
});
vi.mock('./native', () => ({ invoke: (c, a) => h.inv(c, a), listen: async () => () => {} }));
vi.mock('./ask.svelte', async (o) => ({ ...(await o()), ask: async (t) => (h.asked.push(t), h.during(h.asked.length)) }));
vi.mock('./store', async (o) => ({ ...(await o()), isTauri: () => true }));
vi.mock('./fileio', async (o) => ({ ...(await o()), pickTextFile: async () => h.file }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => {} }));
import cty from '../data/cty.csv?raw';
import { app } from './app.svelte';
import { fillBlank, importPlan } from './adif';
import { CtyDb } from './dxcc';
import { weblogOpen } from './online';
import { eqslSettle, matchConfirmation } from './qsl';

const at = (hms, x = {}) => ({ call: 'K1ABC', start: `2026-12-24T${hms}Z`, band: '20m', mode: 'FT8', extra: {}, ...x });
const conf = (hms) => ({ call: 'K1ABC', start: `2026-12-24T${hms}Z`, band: '20m', mode: 'FT8', fields: {} });
beforeEach(() => {
  h.ls.clear();
  app.toast = null;
  app.cty = CtyDb.parse(cty);
});
afterEach(() => vi.useRealTimers());

it('o mesmo contato dos dois lados da virada do minuto não entra repetido', () => {
  for (const [a, b] of [['12:00:59', '12:01:01'], ['12:01:01', '12:00:59'], ['12:59:58', '13:00:05']]) {
    const p = importPlan([at(a, { id: 1 })], [at(b)]);
    expect([p.fresh.length, p.dups, p.near.length]).toEqual([0, 1, 0]);
  }
  const day = importPlan([at('23:59:58', { id: 1 })], [{ ...at('00:00:02'), start: '2026-12-25T00:00:02Z' }]);
  expect(day.fresh).toHaveLength(0);
  // longe, sem segundos, outro modo ou outra estação: é outro contato
  expect(importPlan([at('12:00:40', { id: 1 })], [at('12:01:01')]).fresh).toHaveLength(1);
  expect(importPlan([at('12:00:55', { id: 1 })], [at('12:01:00')]).fresh).toHaveLength(1);
  expect(importPlan([at('12:00:59', { id: 1, mode: 'CW' })], [at('12:01:01')]).fresh).toHaveLength(1);
  expect(importPlan([at('12:00:59', { id: 1, stationCall: 'PR8EP' })], [at('12:01:01', { stationCall: 'PR8EP/P' })]).fresh).toHaveLength(1);
});

it('o do próprio minuto vale antes do vizinho', () => {
  const log = [at('12:00:59', { id: 1 }), at('12:01:03', { id: 2 })];
  expect(importPlan(log, log.map((q) => ({ ...q, id: undefined }))).dups).toBe(2);
});

it('confirmação sem segundos entre o minuto dela e o vizinho fica para o operador', () => {
  expect(matchConfirmation([at('11:59:59', { id: 1 }), at('12:00:45', { id: 2 })], conf('12:00:00'))).toBe('ambiguous');
  expect(matchConfirmation([at('11:59:59', { id: 1 })], conf('12:00:00')).id).toBe(1);
  expect(matchConfirmation([at('11:58:00', { id: 1 }), at('12:00:45', { id: 2 })], conf('12:00:00')).id).toBe(2);
});

it('completar um DATA não põe o fim antes do início', () => {
  const p = importPlan([at('12:00:20', { id: 1, mode: 'DATA' })], [at('12:00:05', { end: '2026-12-24T12:00:10Z', name: 'ANA' })]);
  expect(p.named[0]).toMatchObject({ mode: 'FT8', name: 'ANA' });
  expect(p.named[0].end).toBeUndefined();
  expect(fillBlank(at('12:00:05'), at('12:00:05', { end: '2026-12-24T12:01:10Z' })).end).toBe('2026-12-24T12:01:10Z');
});

it('completar um DATA de outro país não mistura lugar nem confirmação', () => {
  const q = at('12:00:05', { dxcc: 108, country: 'Brazil', cont: 'SA', cqz: 11, ituz: 13, grid: 'GI75', qth: 'Bacabal', lotwRcvd: 'Y', name: 'ANA', extra: { IOTA: 'SA-001' } });
  const [r] = importPlan([at('12:00:05', { id: 1, mode: 'DATA', dxcc: 291 })], [q]).named;
  expect(r).toEqual(at('12:00:05', { id: 1, mode: 'FT8', dxcc: 291, name: 'ANA', submode: undefined }));
  expect(importPlan([at('12:00:05', { id: 1, mode: 'DATA', dxcc: 108 })], [q]).named[0]).toMatchObject({ grid: 'GI75', lotwRcvd: 'Y', extra: { IOTA: 'SA-001' } });
});

it('base de países com um número DXCC faltando não serve', () => {
  expect(CtyDb.parse(cty).sane).toBe(true);
  const bad = cty.replace('PY,Brazil,108,', 'PY,Brazil,0,');
  expect(bad).not.toBe(cty);
  expect(CtyDb.parse(bad).sane).toBe(false);
});

it('aviso do eQSL vale só para o QSO do modo e da banda que ele cita', () => {
  const [a, b] = [at('12:00:05'), at('12:00:20', { mode: 'SSB', band: '40m' })];
  const w = (text) => ({ added: 1, total: 2, dups: 0, warnings: [{ text, dup: false, date: '20261224', time: '1200', call: 'K1ABC' }] });
  const r = eqslSettle([a, b], w('Bad Mode: FT8'));
  expect([r.rejected.map((x) => x.q), r.sent, r.sure]).toEqual([[a], [b], true]);
  // sem dizer qual: nenhum é dado como recusado nem como enviado
  const u = eqslSettle([a, b], w('Bad QSO Time'));
  expect([u.rejected, u.sent, u.sure]).toEqual([[], [], false]);
});

it('uma gravação recusada não leva o resto do lote, e o recusado é tentado de novo', async () => {
  vi.useFakeTimers();
  let full = true;
  const tried = [];
  app.store = { add: async (q) => { tried.push(q.call); if (full && q.call === 'K1AAA') throw new Error('disco cheio'); return { ...q, id: tried.length }; }, update: async () => {} };
  app.log = [];
  const adif = (c) => `<CALL:5>${c}<QSO_DATE:8>20261224<TIME_ON:6>120005<BAND:3>20m<MODE:3>FT8<EOR>`;
  app.queueExternal('N1MM', adif('K1AAA') + adif('K2XYZ'));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(app.log.map((q) => q.call)).toEqual(['K2XYZ']);
  expect(app.unsaved).toEqual(['K1AAA']);
  expect(app.unsavedIds).toHaveLength(1);
  // o mesmo QSO outra vez não vira dois
  app.queueExternal('N1MM', adif('K1AAA'));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(app.unsavedIds).toHaveLength(1);
  // ainda sem espaço: continua guardado
  await vi.advanceTimersByTimeAsync(40_000);
  expect(app.unsaved).toEqual(['K1AAA']);
  full = false;
  await vi.advanceTimersByTimeAsync(40_000);
  expect(app.log.map((q) => q.call).sort()).toEqual(['K1AAA', 'K2XYZ']);
  expect(app.unsaved).toEqual([]);
  const n = tried.length;
  await vi.advanceTimersByTimeAsync(120_000);
  expect(tried).toHaveLength(n);
});

it('o recusado que daria o modo a um DATA continua completando o DATA', async () => {
  vi.useFakeTimers();
  let full = true;
  app.store = { add: async (q) => ({ ...q, id: 9 }), update: async () => { if (full) throw new Error('ocupado'); } };
  app.log = [at('12:00:05', { id: 1, mode: 'DATA' })];
  app.queueExternal('N1MM', '<CALL:5>K1ABC<QSO_DATE:8>20261224<TIME_ON:6>120005<BAND:3>20m<MODE:3>FT8<EOR>');
  await vi.advanceTimersByTimeAsync(5_000);
  expect([app.log.map((q) => q.mode), app.unsaved]).toEqual([['DATA'], ['K1ABC']]);
  full = false;
  await vi.advanceTimersByTimeAsync(40_000);
  expect([app.log.map((q) => q.mode), app.unsaved]).toEqual([['FT8'], []]);
});

it('Wavelog por http:// só avisa fora da rede de casa', () => {
  for (const u of ['http://log.exemplo.com', 'http://8.8.8.8/index.php', 'HTTP://log.exemplo.com:8080', 'http://192.168.1.5.exemplo.com', 'http://172.32.0.1']) expect(weblogOpen(u), u).toBe(true);
  for (const u of ['', 'log.exemplo.com', 'https://log.exemplo.com', 'http://localhost:8080', 'http://127.0.0.1', 'http://192.168.1.5/', 'http://10.0.0.2', 'http://172.16.0.9', 'http://servidor', 'http://nas.local', 'http://[::1]:80']) expect(weblogOpen(u), u).toBe(false);
});
