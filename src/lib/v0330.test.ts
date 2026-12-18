/** 0.33.0: filtros do cluster, memórias de frequência e horário de silêncio dos alertas. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
const ls = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return m;
});
const som = vi.hoisted(() => ({ n: 0 }));
vi.mock('./decodes.svelte', () => ({ beep: () => som.n++, flash: async () => undefined, decodes: {} }));

import cty from '../data/cty.csv?raw';
import { alerts } from './alerts.svelte';
import { app } from './app.svelte';
import { isQuiet, NO_QUIET } from './clusteralert';
import { CtyDb } from './dxcc';
import { grouped, memFreq, memories, type Memory } from './memories.svelte';
import { rig } from './rig.svelte';
import { filtersOn, inBeam, loadFilter, NO_FILTER, saveFilter, spotPasses, workedSlots, type SpotFilter } from './spotfilter';
import type { SpotItem } from './spots';

const S = (call: string, mode = 'CW', band = '20m'): SpotItem => ({ spotter: 'X', freqKhz: 14020, call, comment: '', time: '', at: 0, band, mode });
const pass = (s: SpotItem, f: Partial<SpotFilter>, call = '', log: Qso[] = [], az?: number, beam?: number) => spotPasses(s, { ...NO_FILTER, ...f }, call, workedSlots(log), az, beam);

describe('filtros do cluster', () => {
  it('modo, FT8/FT4 e já trabalhado', () => {
    expect(pass(S('K1ABC'), {})).toBe(true);
    expect(pass(S('K1ABC', 'FT8'), { hide: ['DIGI'] })).toBe(false);
    expect(pass(S('K1ABC', 'SSB'), { hide: ['DIGI', 'CW'] })).toBe(true);
    expect([pass(S('K1ABC', 'FT4'), { noFt: true }), pass(S('K1ABC', 'RTTY'), { noFt: true })]).toEqual([false, true]);
    const log = [{ call: 'K1ABC', band: '20m', mode: 'CW' } as Qso];
    expect(pass(S('K1ABC'), { noWorked: true }, '', log)).toBe(false);
    expect(pass(S('K1ABC', 'SSB'), { noWorked: true }, '', log)).toBe(true);
    expect(pass(S('K1ABC', 'CW', '40m'), { noWorked: true }, '', log)).toBe(true);
  });
  it('indicativo: pedaço, ou com curinga', () => {
    expect([pass(S('PY2ABC/P'), {}, 'y2a'), pass(S('PY2ABC/P'), {}, 'PY*'), pass(S('PY2ABC/P'), {}, 'K*'), pass(S('PY2ABC/P'), {}, '*/P')]).toEqual([true, true, false, true]);
  });
  it('direção: 30° para cada lado, passando pelo norte, e o caminho longo', () => {
    expect([inBeam(350, 0), inBeam(31, 0), inBeam(30, 0), inBeam(10, 350)]).toEqual([true, false, true, true]);
    expect(pass(S('K1ABC'), { dir: '0' }, '', [], 180, 0)).toBe(false);
    expect(pass(S('K1ABC'), { dir: '0', long: true }, '', [], 180, 0)).toBe(true);
    // país desconhecido não aparece com a direção ligada
    expect(pass(S('K1ABC'), { dir: '0' }, '', [], undefined, 0)).toBe(false);
    // rotor desligado: não esconde nada
    expect(pass(S('K1ABC'), { dir: 'rotor' }, '', [], 180, undefined)).toBe(true);
  });
  it('fica guardado, e arquivo estragado não derruba o painel', () => {
    const f: SpotFilter = { ...NO_FILTER, hide: ['CW'], dir: '90' };
    saveFilter(f);
    expect(loadFilter()).toEqual(f);
    expect(filtersOn(f, 'PY')).toBe(3);
    ls.set('zululog.cluster.filtro', '{"hide":5');
    expect(loadFilter()).toEqual(NO_FILTER);
    ls.set('zululog.cluster.filtro', 'null');
    expect(loadFilter()).toEqual(NO_FILTER);
  });
});

describe('memórias de frequência', () => {
  it('aceita MHz ou kHz, com vírgula ou ponto', () => {
    expect(['7,100', '7.100', '7100', '14074,5', '146,52', '1296,2', '15000', '', 'abc', '-7'].map(memFreq)).toEqual([7.1, 7.1, 7.1, 14.0745, 146.52, 1296.2, 15, undefined, undefined, undefined]);
  });
  it('por pasta, sem pasta no fim, e grava', () => {
    const m = (id: string, mhz: number, group: string): Memory => ({ id, name: id, mhz, mode: 'SSB', group, note: '' });
    for (const x of [m('a', 14.2, ''), m('b', 7.1, 'Rodadas'), m('c', 3.7, 'Rodadas'), m('d', 14.1, 'Balizas')]) memories.put(x);
    expect(grouped(memories.list).map(([g, l]) => [g, l.map((x) => x.id)])).toEqual([['Balizas', ['d']], ['Rodadas', ['c', 'b']], ['', ['a']]]);
    memories.put(m('a', 14.3, 'Rodadas'));
    memories.remove('d');
    expect(JSON.parse(ls.get('zululog.memorias')!).map((x: Memory) => [x.id, x.mhz])).toEqual([['a', 14.3], ['b', 7.1], ['c', 3.7]]);
  });
  it('chamar a memória muda banda, modo e rádio, e não apaga o indicativo digitado', async () => {
    const sent: unknown[] = [];
    vi.spyOn(rig, 'setFreq').mockImplementation(async (hz) => (sent.push(hz), true));
    vi.spyOn(rig, 'setMode').mockImplementation(async (m) => (sent.push(m), true));
    app.draft.call = 'PY2ABC';
    app.tune(7.1, 'SSB');
    await new Promise((r) => setTimeout(r));
    expect([app.draft.call, app.draft.band, app.draft.freq, app.draft.mode]).toEqual(['PY2ABC', '40m', '7.1', 'SSB']);
    expect(sent).toEqual([7_100_000, 'LSB']);
    // WWV: só o rádio
    app.tune(10, 'AM');
    expect([app.draft.band, app.draft.mode]).toEqual(['40m', 'SSB']);
  });
});

describe('horário de silêncio', () => {
  const q = { ...NO_QUIET, on: true };
  const h = (x: number) => x * 60;
  it('passa da meia-noite; o fim não entra; hora em branco não silencia', () => {
    expect([h(21), h(22), h(0), h(7) - 1, h(7), h(12)].map((m) => isQuiet(q, m))).toEqual([false, true, true, true, false, false]);
    expect([h(12), h(13), h(14)].map((m) => isQuiet({ ...q, from: '13:00', to: '14:00' }, m))).toEqual([false, true, false]);
    expect([isQuiet({ ...q, from: '' }, h(23)), isQuiet(NO_QUIET, h(23))]).toEqual([false, false]);
    expect([isQuiet({ ...q, dx: true }, h(23), 'NEW_ONE'), isQuiet({ ...q, dx: true }, h(23), 'NEW_BAND')]).toEqual([false, true]);
  });
  beforeEach(() => vi.useRealTimers());
  it('no silêncio o alerta entra na lista sem bipe', () => {
    (app as any).cty = CtyDb.parse(cty);
    vi.useFakeTimers({ now: new Date(2026, 11, 17, 23, 0) });
    alerts.cfg = { ...alerts.cfg, quiet: q };
    alerts.check(S('JA1ABC'));
    expect([alerts.hits.length, som.n]).toEqual([1, 0]);
    vi.setSystemTime(new Date(2026, 11, 18, 12, 0));
    alerts.check(S('ZL1ABC'));
    expect([alerts.hits.length, som.n]).toEqual([2, 1]);
  });
});
