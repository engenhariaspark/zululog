import { describe, expect, it } from 'vitest';
import { bestHours, chance, foF2, predict, ssnFromSfi } from './hfpred';

const bacabal = { lat: -4.2, lon: -44.8 };
const lisboa = { lat: 38.7, lon: -9.1 };
const japao = { lat: 35.7, lon: 139.7 };
const sl = { lat: -2.5, lon: -44.3 }; // São Luís, 200 km
const jun = new Date(Date.UTC(2026, 5, 15));

describe('previsão de HF', () => {
  it('manchas pelo fluxo solar', () => {
    expect(Math.round(ssnFromSfi(150))).toBe(105);
    expect(ssnFromSfi(60)).toBe(0);
  });
  it('foF2 e chance', () => {
    expect(foF2(1, 100)).toBeCloseTo(13, 1);
    expect(foF2(0, 100)).toBeCloseTo(6, 1);
    expect(chance(14, 25, 5)).toBe(1);
    expect(chance(30, 25, 5)).toBe(0);
    expect(chance(5, 25, 5)).toBe(0);
  });
  it('Brasil → Europa com Sol bom: 20m de dia, 10m fecha de noite, 160m de noite', () => {
    const p = predict(bacabal, lisboa, 160, 2, jun);
    expect(p).toHaveLength(24);
    expect(p[15].bands['20m']).toBeGreaterThan(0.7);
    expect(p[15].bands['10m']).toBeGreaterThan(0.3);
    expect(p[4].bands['10m']).toBe(0);
    expect(p[4].bands['40m']).toBeGreaterThan(0.6);
    expect(p[15].bands['160m']).toBe(0);
    expect(p[15].muf).toBeGreaterThan(p[4].muf);
  });
  it('Sol fraco: 10m não abre para a Europa', () => {
    const p = predict(bacabal, lisboa, 68, 2, jun);
    expect(Math.max(...p.map((h) => h.bands['10m']))).toBeLessThan(0.3);
  });
  it('tempestade derruba a MUF', () => {
    const calm = predict(bacabal, japao, 150, 1, jun);
    const storm = predict(bacabal, japao, 150, 7, jun);
    expect(storm[12].muf).toBeLessThan(calm[12].muf);
  });
  it('perto (NVIS): 40m de dia, 20m não', () => {
    const p = predict(bacabal, sl, 130, 2, jun);
    expect(p[15].bands['40m']).toBeGreaterThan(0.5);
    expect(p[15].bands['20m']).toBeLessThan(0.3);
  });
  it('melhores horas', () => {
    const fake = Array.from({ length: 24 }, (_, h) => ({ hour: h, muf: 0, luf: 0, bands: { '20m': h >= 12 && h <= 18 ? 1 : 0, '40m': h <= 3 || h >= 22 ? 1 : 0 } }));
    expect(bestHours(fake, '20m')).toBe('12–19');
    expect(bestHours(fake, '40m')).toBe('22–04');
    expect(bestHours(fake, '10m')).toBe('');
  });
});
