// @ts-nocheck: os testes entram em campos privados
/** 0.48.6: correções da vistoria da 0.48.5. */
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
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ onCloseRequested: async (f) => ((h.close = f), () => {}) }) }));
import cty from '../data/cty.csv?raw';
import { app } from './app.svelte';
import { importPlan } from './adif';
import { guardClose, mayLeave } from './closeguard';
import { CtyDb } from './dxcc';
import { updater } from './update.svelte';
import { vault } from './vault';

const at = (s, x = {}) => ({ call: 'K1ABC', start: `2026-12-24T12:00:${s}Z`, band: '20m', mode: 'FT8', extra: {}, ...x });
const nop = async () => {};
beforeEach(() => {
  h.ls.clear();
  Object.assign(h, { full: '', asked: [], during: () => true, inv: async () => undefined });
  Object.assign(app, { log: [], parked: [], toast: null, dbOpen: true });
  app.clearDraft();
  app.setCall('');
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('A06: o "sim" não vale para o QSO que chegou com a pergunta aberta', async () => {
  let l = ['K1ABC'];
  h.during = (n) => { if (n === 1) l = ['K1ABC', 'K2XYZ']; return n === 1; };
  expect(await mayLeave(() => l, nop)).toBe(false);
  expect(h.asked).toHaveLength(2);
  expect(h.asked[1]).toContain('K2XYZ');
  // nada novo: uma pergunta só; e o que chegou e já se gravou sozinho não é perguntado
  h.asked = []; h.during = () => true;
  expect([await mayLeave(() => l, nop), h.asked.length]).toEqual([true, 1]);
  h.asked = []; l = ['K1ABC']; h.during = () => ((l = ['K1ABC', 'K3NEW']), true);
  expect([await mayLeave(() => l, async () => void (l = ['K1ABC'])), h.asked.length]).toEqual([true, 1]);
});
it('A06: o mesmo ao fechar a janela', async () => {
  let l = ['K1ABC'];
  h.during = (n) => { if (n === 1) l = ['K2XYZ']; return n === 1; };
  guardClose(() => l, nop);
  await vi.waitFor(() => expect(h.close).toBeTruthy());
  let stay = 0;
  await h.close({ preventDefault: () => void stay++ });
  expect([h.asked.length, stay]).toEqual([2, 1]);
});
it('A06: na atualização, em cada uma das perguntas', async () => {
  const run = async (when) => {
    let installed = 0;
    h.asked = [];
    Object.assign(app, { incoming: [{ id: 1, label: 'K1ABC' }] });
    // recusa a que vem depois da chegada de um QSO novo durante a pergunta `when`
    h.during = (n) => { if (n === when) app.incoming = [...app.incoming, { id: 50 + n, label: 'K2XYZ' }]; return n <= when; };
    Object.assign(updater, { progress: null, latest: { version: '9.9.9', url: 'x', auto: true }, pending: { version: '9.9.9', download: async () => { if (when === 2) app.incoming = [...app.incoming, { id: 9, label: 'K9DL' }]; }, install: async () => void installed++ } });
    vi.spyOn(app, 'backupBefore').mockResolvedValue(undefined);
    await updater.install();
    app.incoming = [];
    return [h.asked.length, installed, updater.progress];
  };
  expect(await run(1)).toEqual([2, 0, null]);
  expect(await run(2)).toEqual([3, 0, null]);
  expect((await run(0)).slice(0, 2)).toEqual([1, 0]);
  expect((await run(99)).slice(0, 2)).toEqual([1, 1]);
});
it('A02: o "DATA" que ganha o modo na importação ganha também o que faltava, e nada escrito muda', () => {
  const q = at('05', { name: 'Alice', grid: 'FN31', lotwRcvd: 'Y', extra: { IOTA: 'NA-001', FREQ_RX: '145.9' } });
  const [n] = importPlan([at('05', { id: 1, mode: 'DATA' })], [q]).named;
  expect(n).toMatchObject({ id: 1, mode: 'FT8', name: 'Alice', grid: 'FN31', lotwRcvd: 'Y', extra: { IOTA: 'NA-001', FREQ_RX: '145.9' } });
  const [k] = importPlan([at('05', { id: 1, mode: 'DATA', name: 'Bob', lotwRcvd: 'N', extra: { IOTA: 'SA-001', BAND_RX: '2m' } })], [q]).named;
  expect(k).toMatchObject({ name: 'Bob', lotwRcvd: 'N', grid: 'FN31', extra: { IOTA: 'SA-001', BAND_RX: '2m' } });
  expect(k.extra.FREQ_RX).toBeUndefined();
});
it('A03: o ambíguo não conta também como já gravado', () => {
  const log = [at('05', { id: 1, stationCall: 'PR8EP' }), at('05', { id: 2, stationCall: 'PR8EP/P' })];
  const p = importPlan(log, [at('05', { extra: { SAT_NAME: 'AO-91' } })]);
  expect([p.ambiguous.length, p.dups, p.fresh.length, p.sat.length, p.near.length]).toEqual([1, 0, 0, 0, 0]);
  expect(importPlan(log, [at('05')]).dups).toBe(1);
});
it('A04: número trocado, prefixos perdidos e alias quebrado não tomam o lugar da base; mudança normal passa', () => {
  const L = cty.trim().split(/\r?\n/);
  const good = CtyDb.parse(cty);
  const br = L.findIndex((l) => l.startsWith('PY,')), ma = L.findIndex((l) => l.startsWith('1A,'));
  const ok = (f) => { const l = [...L]; f(l); const d = CtyDb.parse(l.join('\n')); return d.sane && d.covers(good); };
  const num = (l, i, n) => { const c = l[i].split(','); c[2] = n; l[i] = c.join(','); };
  expect(br >= 0 && ma >= 0).toBe(true);
  expect(ok(() => {})).toBe(true);
  expect(ok((l) => { l[br] = l[br].split(',').slice(0, 9).join(',') + ',PY;'; })).toBe(false);
  expect(ok((l) => { num(l, br, '246'); num(l, ma, '108'); })).toBe(false);
  expect(ok((l) => { l[br] = l[br].replace('PR8[13]', 'PR8[broken]'); })).toBe(false);
  // expedição nova, indicativo que saiu, um prefixo a menos
  expect(ok((l) => { l[br] = l[br].replace(' PP ', ' ').replace(/ =PQ5P\/C/, '').replace(/;$/, ' =PY0NEW(11)[13];'); })).toBe(true);
});
it('A05: base com erro aberta à mão entra, mas avisa', async () => {
  const L = cty.trim().split(/\r?\n/);
  const c = L[0].split(','); c[2] = '9999';
  const say = vi.spyOn(app, 'notify');
  h.file = { name: 'x.csv', text: [c.join(','), ...L.slice(1)].join('\n') };
  await app.loadCty();
  h.file = { name: 'cty.csv', text: cty };
  await app.loadCty();
  expect(say.mock.calls.map(([t, k]) => [t.includes('ATENÇÃO'), k])).toEqual([[true, 'erro'], [false, 'ok']]);
});
it('A07: a marca velha de apagar não leva a senha nova', async () => {
  const K = 'zululog.lookup';
  const box = { 'lookup.password': 'velha' };
  let down = true;
  h.inv = async (c, a) => {
    if (c === 'cofre_ler') return { ...box };
    if (down) throw new Error('ipc');
    if (a.valor) box[a.nome] = a.valor; else delete box[a.nome];
  };
  const v = new vault.constructor();
  await v.open();
  v.save(K, { password: '' });
  await v.settled();
  expect(h.ls.get('zululog.cofre.apagar')).toContain('lookup.password');
  down = false;
  h.full = 'cofre';
  v.save(K, { password: 'nova' });
  await v.settled();
  h.full = '';
  const again = new vault.constructor();
  await again.open();
  expect(again.fill(K, JSON.parse(h.ls.get(K))).password).toBe('nova');
  expect([box['lookup.password'], JSON.parse(h.ls.get(K)).password, h.ls.get('zululog.cofre.apagar')]).toEqual(['nova', '', '[]']);
});
it('A10: o aviso de falha só conta como visto depois de ficar na tela', async () => {
  vi.useFakeTimers();
  const did = [];
  h.inv = async (c) => (did.push(c), c === 'falha_anterior' ? { quando: '2026-12-28 18:24:11Z', arquivo: 'falhas.txt' } : null);
  await app.lastCrash();
  expect(app.toast.text).toContain('falhas.txt');
  vi.advanceTimersByTime(1000);
  app.notify('WSJT-X conectado');
  vi.advanceTimersByTime(7500);
  expect(did).not.toContain('falha_vista');
  app.notify('outro', 'ok', 4000);
  vi.advanceTimersByTime(8000);
  expect(app.toast.text).toContain('falhas.txt');
  vi.advanceTimersByTime(9000);
  expect(did.filter((c) => c === 'falha_vista')).toHaveLength(1);
});
