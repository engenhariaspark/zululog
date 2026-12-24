/** 0.39.0: colunas do log, direções e correção do rotor, faróis NCDXF. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const ls = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return m;
});
import { gridToLatLon, isGrid } from './geo';
import { cleanCols, colsOf, DEFAULT_COLS, LOG_COLS, moveCol, toggleCol } from './logcols';
import { BEACON_BANDS, BEACONS, bandOfBeacon, beaconAt, CYCLE, slotLeft, waitFor } from './ncdxf';
import { cleanDirs, cleanOffset, cleanPark, suggestedDirs } from './rotordirs';
import type { Qso } from './types';

const Q: Qso = {
  call: 'JA1ABC', start: '2026-12-10T12:34:00Z', end: '2026-12-10T12:36:00Z', band: '20m', mode: 'CW', freq: 14.025, grid: 'PM95', myGrid: 'GI75su', txPwr: 25, cqz: 25, stationCall: 'PR8EP',
  extra: { IOTA: 'AS-007', SIG: 'POTA', SIG_INFO: 'JP-0001', SAT_NAME: 'RS-44', STATE: '10' },
};

describe('colunas do log', () => {
  it('guardado estragado, repetido ou sem o indicativo', () => {
    expect(cleanCols(null)).toEqual(DEFAULT_COLS);
    expect(cleanCols([])).toEqual(DEFAULT_COLS);
    expect(cleanCols(['band', 'band', 'nada', 7])).toEqual(['call', 'band']);
    expect(new Set(LOG_COLS.map((c) => c.id)).size).toBe(LOG_COLS.length);
  });
  it('pôr, tirar e mudar de lugar', () => {
    expect(toggleCol(['call', 'band'], 'km')).toEqual(['call', 'band', 'km']);
    expect(toggleCol(['call', 'band'], 'band')).toEqual(['call']);
    expect(toggleCol(['band', 'call'], 'call')).toEqual(['band', 'call']);
    expect(moveCol(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveCol(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
  });
  it('o texto de cada uma, e QSO vazio não quebra', () => {
    const v = (id: string) => colsOf([id])[0].text(Q);
    expect(['utc', 'end', 'power', 'refs', 'sat', 'state', 'cqz', 'station'].map(v)).toEqual(['12:34', '12:36', '25 W', 'AS-007, JP-0001', 'RS-44', '10', '25', 'PR8EP']);
    expect(Number(v('km').replace(' km', ''))).toBeGreaterThan(15_000);
    const empty = { call: 'X', start: '2026-12-10T12:34:00Z', band: '', mode: '', extra: undefined } as unknown as Qso;
    for (const c of LOG_COLS) expect(typeof c.text(empty), c.id).toBe('string');
  });
  it('fica guardado', async () => {
    const { logCols } = await import('./logcols.svelte');
    logCols.toggle('km');
    logCols.move('km', -1);
    expect(JSON.parse(ls.get('zululog.colunas')!).slice(-2)).toEqual(['km', 'conf']);
    logCols.reset();
    expect(logCols.ids).toEqual(DEFAULT_COLS);
  });
});

describe('rotor', () => {
  beforeEach(() => ls.clear());
  it('as sugeridas saem do grid', () => {
    const az = Object.fromEntries(suggestedDirs('GI75su').map((d) => [d.label, d.az]));
    // de Bacabal: Europa a nordeste, EUA a noroeste
    expect(az['Europa']).toBeGreaterThan(25);
    expect(az['Europa']).toBeLessThan(45);
    expect(az['EUA leste']).toBeGreaterThan(315);
    expect(az['EUA leste']).toBeLessThan(335);
    expect(suggestedDirs('')).toEqual([]);
  });
  it('campos digitados', () => {
    expect(cleanDirs(null)).toBeNull();
    expect(cleanDirs([{ label: ' Casa ', az: '370' }, { label: '', az: 1 }, { label: 'x', az: '' }, { label: 'y', az: 'abc' }, null])).toEqual([{ label: 'Casa', az: 10 }]);
    expect([cleanOffset('-7.5'), cleanOffset(''), cleanOffset('x'), cleanOffset(999)]).toEqual([-7.5, 0, 0, 180]);
    expect([cleanPark(null), cleanPark(''), cleanPark('0'), cleanPark(-90)]).toEqual([null, null, 0, 270]);
  });
  it('configuração de antes continua valendo', async () => {
    ls.set('zululog.rotor', JSON.stringify({ enabled: true, kind: 'gs232', port: 'COM7' }));
    vi.resetModules();
    const { rotor } = await import('./rotor.svelte');
    expect(rotor.cfg).toMatchObject({ enabled: true, port: 'COM7', offset: 0, dirs: null, park: null });
  });
});

describe('faróis NCDXF', () => {
  const at = (mmss: string) => { const [m, s] = mmss.split(':').map(Number); return Date.UTC(2026, 11, 24, 15, m, s); };
  it('bate com a tabela oficial', () => {
    // ncdxf.org/beacon/beaconschedule.html: início em cada uma das cinco frequências
    const T: [string, string[]][] = [
      ['4U1UN', ['00:00', '00:10', '00:20', '00:30', '00:40']],
      ['JA2IGY', ['01:00', '01:10', '01:20', '01:30', '01:40']],
      ['OH2B', ['02:10', '02:20', '02:30', '02:40', '02:50']],
      ['CS3B', ['02:20', '02:30', '02:40', '02:50', '00:00']],
      ['YV5B', ['02:50', '00:00', '00:10', '00:20', '00:30']],
    ];
    for (const [call, times] of T)
      times.forEach((x, band) => {
        for (const off of [0, 9_999, CYCLE, 19 * CYCLE]) expect(BEACONS[beaconAt(at(x) + off, band)].call, `${call} ${band}`).toBe(call);
      });
    expect([BEACONS.length, BEACON_BANDS.length, CYCLE]).toEqual([18, 5, 180_000]);
    for (const b of BEACONS) expect(isGrid(b.grid) && !!gridToLatLon(b.grid), b.call).toBe(true);
  });
  it('contagem até entrar no ar', () => {
    for (let ms = at('00:00'); ms < at('03:00'); ms += 1700)
      for (let b = 0; b < 18; b++)
        for (let f = 0; f < 5; f++) {
          const w = waitFor(ms, b, f);
          expect(w >= 0 && w < CYCLE).toBe(true);
          expect(beaconAt(ms + w, f)).toBe(b);
          if (w) expect(beaconAt(ms + w - 1, f)).not.toBe(b);
          else expect(bandOfBeacon(ms, b)).toBe(f);
        }
    expect(slotLeft(at('00:03'))).toBe(7000);
  });
});
