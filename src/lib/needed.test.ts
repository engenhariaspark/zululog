import { describe, expect, it } from 'vitest';
import { bestOpening, dxccCount, dxccEntities, neededEntities } from './needed';
import { predict } from './hfpred';
import type { Entity, Qso } from './types';

const ent = (name: string, dxcc: number | undefined, lat: number, lon: number, waeOnly = false): Entity => ({ name, dxcc, prefix: name.slice(0, 2), cont: 'EU', cqz: 14, ituz: 27, lat, lon, tz: 0, waeOnly });
const ENTS = [ent('Japan', 339, 36, 138), ent('Germany', 230, 51, 10), ent('Brazil', 108, -10, -50), ent('Sicily', 248, 37, 14, true), ent('Japan', 339, 36, 138)];
const q = (dxcc: number, band: string, conf = false): Qso => ({ call: 'X', start: '2026-01-01T00:00:00Z', band, mode: 'SSB', dxcc, lotwRcvd: conf ? 'Y' : undefined, extra: {} });
const LOG = [q(230, '20m', true), q(108, '40m'), q(108, '20m')];

describe('o que falta', () => {
  it('só entidades do DXCC, sem repetir', () => {
    expect(dxccEntities(ENTS).map((e) => e.name)).toEqual(['Japan', 'Germany', 'Brazil']);
  });
  it('não trabalhadas e sem confirmação', () => {
    expect(neededEntities(LOG, ENTS, 'unworked').map((r) => r.entity.name)).toEqual(['Japan']);
    expect(neededEntities(LOG, ENTS, 'unconfirmed').map((r) => r.entity.name)).toEqual(['Brazil']);
  });
  it('numa banda', () => {
    expect(neededEntities(LOG, ENTS, 'unworked', '40m').map((r) => r.entity.name)).toEqual(['Japan', 'Germany']);
    expect(neededEntities(LOG, ENTS, 'unconfirmed', '40m').map((r) => r.entity.name)).toEqual(['Brazil']);
    expect(neededEntities(LOG, ENTS, 'unconfirmed', '20m').map((r) => r.entity.name)).toEqual(['Brazil']);
  });
  it('distância e rumo', () => {
    const r = neededEntities(LOG, ENTS, 'unworked', '', { lat: -4.5, lon: -44.5 })[0];
    expect(r.km).toBeGreaterThan(15000);
    expect(r.az).toBeGreaterThanOrEqual(0);
  });
  it('contagem do DXCC', () => {
    expect(dxccCount(LOG, ENTS)).toEqual({ total: 3, worked: 2, confirmed: 1 });
  });
  it('melhor abertura', () => {
    const p = predict({ lat: -4.5, lon: -44.5 }, { lat: 51, lon: 10 }, 150, 2, new Date('2026-03-20T00:00:00Z'));
    const b = bestOpening(p, 15);
    expect(b.band).toMatch(/m$/);
    expect(b.hours).not.toBe('');
    expect(b.now).toBeGreaterThan(0);
    expect(bestOpening(p, 15, '160m').band).toBe('160m');
  });
});

describe('banda mais alta que abre', () => {
  it('prefere a banda alta com 2 horas ou mais', () => {
    const mk = (bands: Record<string, number>, hour: number) => ({ hour, muf: 20, luf: 3, bands });
    const p = Array.from({ length: 24 }, (_, h) => mk({ '40m': 0.9, '20m': h >= 12 && h <= 15 ? 0.8 : 0, '10m': h === 14 ? 0.9 : 0 }, h));
    const b = bestOpening(p, 14);
    expect(b.band).toBe('20m');
    expect(b.hours).toBe('12–16');
    expect(b.nowBand).toBe('10m');
  });
});
