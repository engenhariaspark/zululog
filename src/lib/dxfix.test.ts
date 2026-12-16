import { describe, expect, it } from 'vitest';
import { completeFromLookup, needsFill } from './bulkfill';
import { distanceKm } from './geo';
import { bestHours, type HourPred } from './hfpred';
import { parseSolarXml } from './propagation';
import { CallLookup, type CallData } from './qrz';
import { spotDefaults } from './spotout';
import { spotMode } from './spots';
import { greatCircle } from './sun';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'PY2AA', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'CW', extra: {}, ...p });

describe('ficha de casa × estação portátil', () => {
  const d: CallData = { call: 'W1AW', name: 'Hiram Maxim', qth: 'Newington', grid: 'FN31PR', state: 'CT', county: 'Hartford', iota: 'NA-001', qslVia: 'K1XX', source: 'QRZ.com' };
  const fill = (call: string) => completeFromLookup(q({ call, dxcc: 291 }), d).fields;
  it('portátil só leva nome e QSL via', () => {
    expect(fill('W1AW/4')).toEqual(['name', 'qslVia']);
    expect(fill('KH6/W1AW')).toEqual(['name', 'qslVia']);
    expect(fill('W1AW/QRP')).toHaveLength(7);
    expect(fill('W1AW')).toHaveLength(7);
  });
  it('portátil com nome não é consultado à toa', () => {
    expect(needsFill(q({ call: 'W1AW/4', name: 'Hiram', extra: { QSL_VIA: 'K1XX' } }))).toBe(false);
    expect(needsFill(q({ call: 'W1AW', name: 'Hiram', extra: { QSL_VIA: 'K1XX' } }))).toBe(true);
  });
});

it('sessão recusada é erro, não "não encontrado"', async () => {
  const ok = '<QRZDatabase><Session><Key>abc</Key></Session></QRZDatabase>';
  const bad = '<QRZDatabase><Session><Error>Invalid session key</Error></Session></QRZDatabase>';
  const c = new CallLookup({ service: 'qrz', user: 'a', password: 'b', fill: true }, async (u) => (u.includes('username=') ? ok : bad));
  await expect(c.lookup('W1AW')).rejects.toThrow('Invalid session key');
});

it('spot: tudo do QSO de agora ou tudo do último', () => {
  const last = { call: 'K1ABC', freq: 7.025, mode: 'CW' };
  expect(spotDefaults({ call: '', freq: '14.074', mode: 'FT8' }, last, 14.074)).toEqual({ call: 'K1ABC', mhz: 7.025, mode: 'CW' });
  expect(spotDefaults({ call: 'W1AW', freq: '14,025', mode: 'CW' }, last, 21)).toEqual({ call: 'W1AW', mhz: 14.025, mode: 'CW' });
  expect(spotDefaults({ call: 'W1AW', freq: '', mode: 'CW' }, last, 21)).toMatchObject({ mhz: 21 });
});

it('FT4 em 80 m', () => {
  expect([3573, 3574.9, 3575, 3577.5, 3578].map((f) => spotMode(f, ''))).toEqual(['FT8', 'FT8', 'FT4', 'FT4', 'SSB']);
  expect(spotMode(3575.2, 'FT8 -10')).toBe('FT8');
});

it('resposta solar cortada não vale', () => {
  expect(parseSolarXml('<solar><solardata><updated>16 Dec</updated><solarflux>15')).toBeNull();
  expect(parseSolarXml('<solar><solardata><solarflux>150</solarflux></solardata></solar>')?.sfi).toBe(150);
});

it('banda aberta o dia todo', () => {
  const p = Array.from({ length: 24 }, (_, hour) => ({ hour, muf: 20, luf: 2, bands: { '20m': 1 } })) as HourPred[];
  expect(bestHours(p, '20m')).toBe('24 h');
});

it('círculo máximo perto do antípoda', () => {
  const a = { lat: -4.2, lon: -44.8 };
  for (const b of [{ lat: 4.2, lon: 135.2 }, { lat: 4.2, lon: 135.2001 }, { lat: 4.199999999, lon: 135.2 }, { lat: 35, lon: 139 }]) {
    const p = greatCircle(a, b, 96);
    const step = distanceKm(a, b) / 96;
    for (let i = 1; i < p.length; i++) expect(distanceKm(p[i - 1], p[i])).toBeCloseTo(step, 0);
    expect(distanceKm(p[0], a)).toBeLessThan(0.01);
    expect(distanceKm(p[96], b)).toBeLessThan(0.01);
  }
});
