import { describe, expect, it } from 'vitest';
import { bearing, distanceKm, gridToLatLon, isGrid, latLonToGrid } from './geo';

describe('grid', () => {
  it('valida', () => {
    expect(isGrid('GI85')).toBe(true);
    expect(isGrid('gi85ab')).toBe(true);
    expect(isGrid('ZZ99')).toBe(false);
  });
  it('ida e volta', () => {
    const p = gridToLatLon('GI85ma')!;
    expect(latLonToGrid(p.lat, p.lon)).toBe('GI85ma');
  });
  it('JO62 (Berlim) fica no hemisfério norte e leste', () => {
    const p = gridToLatLon('JO62')!;
    expect(p.lat).toBeCloseTo(52.5, 1);
    expect(p.lon).toBeCloseTo(13, 1);
  });
  it('distância e rumo', () => {
    const a = { lat: 0, lon: 0 };
    expect(distanceKm(a, { lat: 0, lon: 90 })).toBeCloseTo(10007.5, 0);
    expect(bearing(a, { lat: 0, lon: 90 })).toBeCloseTo(90, 5);
    expect(bearing(a, { lat: 10, lon: 0 })).toBeCloseTo(0, 5);
  });
});

describe('grid nas bordas do mapa', () => {
  it('+180° e −180° dão o mesmo grid, sempre válido', () => {
    expect(latLonToGrid(0, 180)).toBe('AJ00aa');
    expect(latLonToGrid(0, -180)).toBe('AJ00aa');
    expect(latLonToGrid(0, 181)).toBe(latLonToGrid(0, -179));
    for (const [lat, lon] of [[90, 0], [-90, 0], [90, 180], [89.999, 179.999]]) expect(isGrid(latLonToGrid(lat, lon))).toBe(true);
  });
});
