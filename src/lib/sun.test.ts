import { describe, expect, it } from 'vitest';
import { greatCircle, subsolar, sunAltitude } from './sun';

describe('sol', () => {
  it('solstício de junho: Sol sobre o trópico de Câncer', () => {
    const s = subsolar(new Date(Date.UTC(2026, 5, 21, 12, 0)));
    expect(s.lat).toBeGreaterThan(23.2);
    expect(s.lat).toBeLessThan(23.6);
    // meio-dia UTC: perto de Greenwich (equação do tempo < 2°)
    expect(Math.abs(s.lon)).toBeLessThan(2);
  });
  it('equinócio: dia em Bacabal ao meio-dia local, noite à meia-noite', () => {
    const noon = subsolar(new Date(Date.UTC(2026, 2, 20, 15, 0)));
    expect(sunAltitude(-4.2, -44.8, noon)).toBeGreaterThan(80);
    const night = subsolar(new Date(Date.UTC(2026, 2, 21, 3, 0)));
    expect(sunAltitude(-4.2, -44.8, night)).toBeLessThan(-70);
  });
});

describe('círculo máximo', () => {
  it('começa e termina nos pontos', () => {
    const p = greatCircle({ lat: -4.2, lon: -44.8 }, { lat: 35.7, lon: 139.7 }, 10);
    expect(p).toHaveLength(11);
    expect(p[0].lat).toBeCloseTo(-4.2, 5);
    expect(p[10].lon).toBeCloseTo(139.7, 5);
  });
});
