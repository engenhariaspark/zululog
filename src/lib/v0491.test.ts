// @ts-nocheck: os testes entram em campos privados
/** 0.49.1: correções das vistorias de 01/01/2027. */
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) },
    location: { reload: () => {} },
  });
  return { ups: [] as any[], codes: [] as number[], file: null as any };
});
vi.mock('./native', () => ({
  invoke: async (c, a) => {
    if (c === 'tqsl_certs') return [];
    if (c !== 'tqsl_upload') return undefined;
    h.ups.push(a);
    const code = h.codes.shift() ?? 0;
    return { code, ok: code === 0, message: 'x', output: '' };
  },
  listen: async () => () => {},
}));
vi.mock('./fileio', async (o) => ({ ...(await o()), pickTextFile: async () => h.file }));
import cty from '../data/cty.csv?raw';
import { app } from './app.svelte';
import { importPlan, parseAdif } from './adif';
import { CtyDb } from './dxcc';
import { qsl } from './qslsync.svelte';
import { emptyDraft, parkIn, unsavedCalls } from './qsoentry';
import { emptyStation } from './settings';

const at = (hms, x = {}) => ({ call: 'K1ABC', start: `2026-12-24T${hms}Z`, band: '20m', mode: 'FT8', extra: {}, ...x });
const st = (call, grid) => ({ ...emptyStation, call, grid });
/** Banco em que a gravação vale e as próximas `fail` leituras falham. */
const store = () => {
  const s = {
    rows: [], bin: [], fail: 0, n: 100, writes: 0,
    read() { if (s.fail > 0) { s.fail--; throw new Error('disco'); } },
    async all() { s.read(); return s.rows.map((x) => ({ ...x })); },
    async importMany(c, f) { s.writes++; for (const x of f) s.rows.push({ ...x, id: ++s.n }); for (const x of c) s.rows[s.rows.findIndex((y) => y.id === x.id)] = x; return s.all(); },
    async add(q) { s.writes++; const x = { ...q, id: ++s.n }; s.rows.push(x); return x; },
    async updateMany(l) { for (const x of l) s.rows[s.rows.findIndex((y) => y.id === x.id)] = x; },
    async restore(id) { const i = s.bin.findIndex((x) => x.id === id); if (i < 0) return undefined; s.rows.push(...s.bin.splice(i, 1)); s.read(); return s.rows.at(-1); },
  };
  return s;
};
beforeEach(() => {
  app.cty = CtyDb.parse(cty);
  app.blind = false;
  app.toast = null;
  Object.assign(h, { ups: [], codes: [] });
});
afterEach(() => vi.useRealTimers());

// ---- A01
const perfis = (...extra) => {
  app.station = st('PR8EP', 'GI75su');
  app.profiles = { active: 'casa', list: [{ id: 'casa', name: 'Casa', station: st('PR8EP', 'GI75su'), lotwLocation: 'velho' }, ...extra] };
  qsl.cfg.location = 'Casa';
  qsl.tqsl = { path: 'tqsl', locations: ['Casa', 'Praia'] };
  qsl.log = [];
};
const calls = (u) => parseAdif(u.adif).records.map((r) => r.CALL).sort();
const meu = (id, call, myGrid, x = {}) => at(`12:0${id}:05`, { id, call, stationCall: 'PR8EP', myGrid, ...x });

it('A01: QSO de outro grid sem perfil não vai com o local de casa', async () => {
  perfis();
  app.store = store();
  app.log = app.store.rows = [meu(1, 'K1AAA', 'GI75su'), meu(2, 'K2BBB', 'HI22aa'), meu(3, 'K3CCC', undefined), meu(4, 'K4DDD', 'GI75'), meu(5, 'K5EEE', 'GI75aa')];
  expect(qsl.pendingLotw().map((q) => q.id)).toEqual([1, 3, 4, 5]);
  await qsl.uploadLotw();
  expect(h.ups.map((u) => [u.location, calls(u)])).toEqual([['Casa', ['K1AAA', 'K3CCC', 'K4DDD', 'K5EEE']]]);
  expect(app.log.map((q) => q.lotwSent)).toEqual(['Y', undefined, 'Y', 'Y', 'Y']);
  expect(qsl.log.some((l) => l.kind === 'erro' && l.text.includes('HI22aa'))).toBe(true);
  // só ele na fila: nada sai, e a resposta diz por quê
  h.ups = [];
  await qsl.uploadLotw();
  expect(h.ups).toHaveLength(0);
});

it('A01: com perfil, cada um vai com o seu local; um envio que falha não marca nem para o outro', async () => {
  perfis({ id: 'p', name: 'Praia', station: st('PR8EP', 'HI22aa'), lotwLocation: 'Praia' });
  app.store = store();
  app.log = app.store.rows = [meu(1, 'K1AAA', 'GI75su'), meu(2, 'K2BBB', 'HI22aa')];
  h.codes = [11, 0];
  await qsl.uploadLotw();
  expect(h.ups.map((u) => [u.location, calls(u)])).toEqual([['Casa', ['K1AAA']], ['Praia', ['K2BBB']]]);
  expect(app.log.map((q) => q.lotwSent)).toEqual([undefined, 'Y']);
});

it('A01: perfil sem local, dois locais para o mesmo lugar e sem lista do TQSL', () => {
  const noPlace = (g, call = 'PR8EP') => qsl.noPlace(at('12:00:05', { stationCall: call, myGrid: g }));
  perfis({ id: 'p', name: 'P', station: st('PR8EP', 'HI22aa'), lotwLocation: '' });
  expect([noPlace('HI22aa'), noPlace('GI75su')]).toEqual([true, false]);
  perfis({ id: 'p', name: 'P', station: st('PR8EP', 'HI22aa'), lotwLocation: 'A' }, { id: 'r', name: 'R', station: st('PR8EP', 'HI22bb'), lotwLocation: 'B' });
  expect([noPlace('HI22'), noPlace('HI22bb')]).toEqual([true, false]);
  // indicativo sem perfil: o TQSL é quem recusa, como sempre
  expect(noPlace('HI22aa', 'PY8XX')).toBe(false);
  app.station = st('PR8EP', '');
  expect(noPlace('FM18')).toBe(false);
  perfis();
  qsl.tqsl = { path: 'tqsl', locations: [] };
  expect(noPlace('HI22aa')).toBe(false);
});

// ---- A02
const adi = (c) => ({ name: 'a.adi', text: `<EOH><CALL:5>${c}<QSO_DATE:8>20261224<TIME_ON:6>120005<BAND:3>20m<MODE:3>FT8<EOR>` });
it('A02: gravou e não leu de volta: importar de novo não duplica', async () => {
  const s = (app.store = store());
  app.log = [];
  h.file = adi('K1ABC');
  s.fail = 2;
  await app.importAdif();
  expect(s.rows).toHaveLength(1);
  expect(app.toast.text).not.toContain('Entraram 0');
  await app.importAdif();
  expect([s.rows.length, app.log.length]).toEqual([1, 1]);
});

it('A02: enquanto o log não é lido, nada é gravado; ele volta sozinho', async () => {
  vi.useFakeTimers();
  const s = (app.store = store());
  app.log = [];
  h.file = adi('K1ABC');
  s.fail = 4;
  await app.importAdif();
  const w = s.writes;
  await expect(app.addQso(at('13:00:05', { call: 'K9ZZZ' }))).rejects.toThrow('disco');
  expect(s.writes).toBe(w);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(app.log.map((q) => q.call)).toEqual(['K1ABC']);
  await app.addQso(at('13:00:05', { call: 'K9ZZZ' }));
  expect(s.rows).toHaveLength(2);
  const n = s.writes;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.writes).toBe(n);
});

// ---- A03
it('A03: o QSO restaurado aparece mesmo se a leitura dele falhar', async () => {
  const s = (app.store = store());
  s.bin = [at('12:00:05', { id: 7 })];
  app.log = [];
  s.fail = 1;
  expect(await app.restoreQso(7)).toBe(true);
  expect(app.log.map((q) => q.id)).toEqual([7]);
  // e se nem o log dá para ler, avisa em vez de dizer que ele não está na lixeira
  s.bin = [at('14:00:05', { id: 8 })];
  s.fail = 2;
  await expect(app.restoreQso(8)).rejects.toThrow('disco');
  await app.addQso(at('15:00:05'));
  expect(app.log.map((q) => q.id)).toContain(8);
});

// ---- A06
const P = (d = {}, startedAt = '2026-12-24T10:00:00Z', auto = {}) => ({ draft: { ...emptyDraft(), call: 'K1ABC', band: '2m', mode: 'FM', ...d }, startedAt, auto });
it('A06: outro satélite, outra hora ou outra anotação não apaga o que esperava', () => {
  const n = (a, b) => parkIn([a], b).length;
  expect(n(P({ satName: 'SO-50' }), P({ satName: 'AO-91' }))).toBe(2);
  expect(n(P(), P({}, '2026-12-24T11:30:00Z'))).toBe(2);
  expect(n(P({ comment: 'um' }), P({ comment: 'dois' }))).toBe(2);
  expect(n(P({ name: 'ANA' }), P())).toBe(2);
  // o mesmo, com tudo o que tinha: continua trocando
  expect(n(P({ comment: 'um' }), P({ comment: 'um', name: 'ANA' }, '2026-12-24T10:03:00Z'))).toBe(1);
  expect(n(P({ name: 'ANA' }, undefined, { name: 'ANA' }), P())).toBe(1);
});

// ---- A07
it('A07: nome ou grid escritos num spot contam; o que veio sozinho, não', () => {
  const d = { ...emptyDraft(), call: 'K1ABC', name: 'ANA', grid: 'FN31', refs: 'NA-001' };
  expect(unsavedCalls(d, '', {}, [])).toEqual(['K1ABC']);
  expect(unsavedCalls(d, '', {}, [], { name: 'ANA', grid: 'FN31', refs: 'NA-001' })).toEqual([]);
  expect(unsavedCalls(d, '', {}, [], { name: 'ANA', grid: 'FN31' })).toEqual(['K1ABC']);
  app.clearDraft();
  app.parked = [];
  app.spotRefs = () => 'NA-001';
  app.takeSpot({ call: 'K1ABC', band: '20m', freqKhz: 14074, mode: 'FT8' });
  app.fillAuto('K1ABC', { name: 'ANA', grid: 'FN31' });
  expect(app.unsaved).toEqual([]);
  app.draft.qth = 'Boston';
  expect(app.unsaved).toEqual(['K1ABC']);
  app.clearDraft();
});

// ---- B02 (vistoria da 0.48.6)
it('B02: o repetido completa só o que falta', () => {
  const log = [at('12:00:05', { id: 1, name: 'JOHN', dxcc: 291 })];
  const full = at('12:00:05', { name: 'ANA', grid: 'FN31', lotwRcvd: 'Y', lotwSent: 'Y', dxcc: 291, extra: { IOTA: 'NA-001', APP_X: '1' } });
  const p = importPlan(log, [full]);
  expect([p.fresh.length, p.dups, p.filled]).toEqual([0, 1, [at('12:00:05', { id: 1, name: 'JOHN', dxcc: 291, grid: 'FN31', lotwRcvd: 'Y', extra: { IOTA: 'NA-001' } })]]);
  // de novo: nada a fazer
  expect(importPlan(p.filled, [full]).filled).toEqual([]);
  // outro país: nem grid nem confirmação
  expect(importPlan(log, [{ ...full, dxcc: 108 }]).filled).toEqual([]);
  // longe no relógio, ou dois candidatos: fica como está
  expect(importPlan(log, [{ ...full, start: '2026-12-24T12:00:45Z' }]).filled).toEqual([]);
  expect(importPlan([at('12:00:05', { id: 1, stationCall: 'PR8EP' }), at('12:00:05', { id: 2, stationCall: 'PR8EP/P' })], [full]).filled).toEqual([]);
});

it('B02: a ordem do arquivo não muda o resultado, e nada escrito muda', () => {
  let seed = 7;
  const r = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const one = (x = {}) => at(`12:0${r(2)}:${['00', '05', '16', '45', '59'][r(5)]}`, { mode: ['FT8', 'FT8', 'DATA', 'FT4'][r(4)], ...(r(2) ? { name: ['ANA', 'JOHN'][r(2)] } : {}), ...(r(2) ? { grid: 'FN31' } : {}), ...(r(3) ? {} : { lotwRcvd: 'Y' }), ...x });
  for (let i = 0; i < 4000; i++) {
    const log = Array.from({ length: r(3) }, (_, k) => one({ id: k + 1 }));
    const inc = Array.from({ length: 1 + r(4) }, () => one());
    const sum = (l) => { const p = importPlan(log, l); return JSON.stringify([p.fresh, p.named, p.filled].map((x) => x.map((q) => JSON.stringify(Object.entries(q).sort())).sort()).concat([p.dups, p.near.length, p.ambiguous.length])); };
    const a = sum(inc);
    expect(sum([...inc].reverse()), JSON.stringify([log, inc])).toBe(a);
    for (const q of importPlan(log, inc).filled) {
      const was = log.find((x) => x.id === q.id);
      for (const k of ['name', 'grid', 'lotwRcvd', 'start', 'mode']) if (was[k]) expect(q[k]).toBe(was[k]);
    }
  }
});
