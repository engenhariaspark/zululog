/** 0.48.0: rádio que para noutra frequência e linhas do KML pelo grid do QSO. O PTT do FT-897 está no rig.rs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
vi.mock('./native', () => ({ invoke: async () => undefined, listen: async () => () => {} }));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true }));

import { gridToLatLon } from './geo';
import { writeKml, type KmlOptions } from './kml';
import { rig } from './rig.svelte';

describe('A14: o rádio parou numa frequência diferente da pedida', () => {
  let got: unknown[][] = [];
  const at = (freqHz: number) => (rig.live = { ...rig.live, connected: true, freqHz });
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => {
    vi.useFakeTimers();
    got = [];
    rig.onFreqStuck = (...a) => void got.push(a);
    at(7_074_000);
  });
  afterEach(() => vi.useRealTimers());

  it('saiu do lugar e parou noutra: avisa uma vez, com onde está', async () => {
    await rig.setFreq(14_074_000);
    await wait(500);
    at(14_000_000);
    await wait(20_000);
    expect(got).toEqual([[14_074_000, 14_000_000, true]]);
  });
  it('não saiu do lugar: o aviso de antes', async () => {
    await rig.setFreq(14_074_000);
    await wait(20_000);
    expect(got).toEqual([[14_074_000, 7_074_000, false]]);
  });
  it('chegou, mesmo arredondando, e depois o operador girou o VFO: não avisa', async () => {
    await rig.setFreq(14_074_000);
    await wait(500);
    at(14_074_600);
    await wait(500);
    at(14_100_000);
    await wait(20_000);
    expect(got).toEqual([]);
  });
  it('o operador está girando o VFO quando o prazo acaba: não avisa', async () => {
    await rig.setFreq(14_074_000);
    for (let i = 0; i < 40; i++) {
      at(7_080_000 + i * 2000);
      await wait(200);
    }
    expect(got).toEqual([]);
  });
  it('o rádio caiu: não avisa', async () => {
    await rig.setFreq(14_074_000);
    rig.live = { ...rig.live, connected: false, freqHz: 0 };
    await wait(20_000);
    expect(got).toEqual([]);
  });
});

describe('A10: a linha do KML sai de onde o QSO foi feito', () => {
  let n = 0;
  const Q = (x: Partial<Qso>): Qso => ({ id: ++n, call: 'K1ABC', start: `2026-12-18T12:00:${10 + (n % 50)}Z`, band: '20m', mode: 'FT8', grid: 'FN42', extra: {}, ...x }) as Qso;
  const base: KmlOptions = { call: 'PR8EP', home: gridToLatLon('GI75su'), homeGrid: 'GI75su', countryPos: () => undefined, confirmed: () => false };
  const c = (g: string) => { const p = gridToLatLon(g)!; return `${p.lon.toFixed(5)},${p.lat.toFixed(5)},0`; };
  const from = (log: Qso[], o: Partial<KmlOptions> = {}) => [...writeKml(log, { ...base, ...o }).matchAll(/<LineString>.*?<coordinates>(\S+) /g)].map((m) => m[1]);

  it('portátil sai do grid do QSO, com o marcador do lugar', () => {
    expect(from([Q({ myGrid: 'HI21ab' })])).toEqual([c('HI21ab')]);
    expect(writeKml([Q({ myGrid: 'HI21ab' })], base)).toContain('<name>PR8EP HI21AB</name>');
  });
  it('sem o grid no QSO, ou com ele mais curto, vale o da estação e sai uma linha só', () => {
    expect(from([Q({}), Q({ myGrid: 'GI75' }), Q({ myGrid: 'gi75SU' }), Q({ myGrid: 'xx' })])).toEqual([c('GI75su')]);
  });
  it('trabalhada de dois lugares: duas linhas', () => {
    expect(from([Q({ myGrid: 'GI75su' }), Q({ myGrid: 'HI21ab' }), Q({ myGrid: 'HI21ab' })])).toEqual([c('GI75su'), c('HI21ab')]);
  });
  it('estação sem grid: as linhas dos QSOs que têm o seu grid saem', () => {
    expect(from([Q({ myGrid: 'HI21ab' }), Q({ call: 'W1AW' })], { home: undefined, homeGrid: '' })).toEqual([c('HI21ab')]);
  });
});
