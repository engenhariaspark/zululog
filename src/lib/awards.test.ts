import { describe, expect, it } from 'vitest';
import { awardTotals, computeAward, wpxPrefix } from './awards';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'X', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });

describe('WPX', () => {
  it('prefixos comuns', () => {
    expect(wpxPrefix('PR8EP')).toBe('PR8');
    expect(wpxPrefix('W1AW')).toBe('W1');
    expect(wpxPrefix('4X1AB')).toBe('4X1');
    expect(wpxPrefix('3DA0XX')).toBe('3DA0');
    expect(wpxPrefix('2E0ABC')).toBe('2E0');
    expect(wpxPrefix('T88AB')).toBe('T88');
  });
  it('portátil e prefixo de outro país', () => {
    expect(wpxPrefix('PR8EP/P')).toBe('PR8');
    expect(wpxPrefix('W1AW/4')).toBe('W4');
    expect(wpxPrefix('PY/W1AW')).toBe('PY0');
    expect(wpxPrefix('VP2M/K1ABC')).toBe('VP2M');
    expect(wpxPrefix('CT3/DL1ABC')).toBe('CT3');
  });
});

describe('diplomas', () => {
  const log = [
    q({ call: 'JA1A', dxcc: 339, country: 'Japan', cqz: 25, cont: 'AS', lotwRcvd: 'Y' }),
    q({ call: 'W1AW', dxcc: 291, country: 'United States', cqz: 5, cont: 'NA', band: '40m', mode: 'CW', extra: { STATE: 'CT' } }),
    q({ call: 'K6XX', dxcc: 291, country: 'United States', cqz: 3, cont: 'NA', eqslRcvd: 'Y', extra: { STATE: 'ca' } }),
  ];
  it('WAZ tem as 40 zonas e marca trabalhada/confirmada', () => {
    const it = computeAward('waz', log, { lotw: true, qsl: true, eqsl: true });
    expect(it).toHaveLength(40);
    expect(it.find((x) => x.key === '25')?.status).toBe('C');
    expect(it.find((x) => x.key === '5')?.bands['40m']).toBe('W');
    expect(it.find((x) => x.key === '3')?.status).toBe('C');
    expect(awardTotals(it)).toMatchObject({ worked: 3, confirmed: 2 });
  });
  it('WAS sem eQSL', () => {
    const it = computeAward('was', log, { lotw: true, qsl: true, eqsl: false });
    expect(it).toHaveLength(50);
    expect(it.find((x) => x.key === 'CA')?.status).toBe('W');
    expect(it.find((x) => x.key === 'CT')?.modes.CW).toBe('W');
  });
  it('DXCC usa a lista de entidades', () => {
    const ents = [
      { name: 'Japan', dxcc: 339, prefix: 'JA', cont: 'AS', cqz: 25, ituz: 45, lat: 0, lon: 0, tz: 9 },
      { name: 'Brazil', dxcc: 108, prefix: 'PY', cont: 'SA', cqz: 11, ituz: 15, lat: 0, lon: 0, tz: -3 },
    ];
    const it = computeAward('dxcc', log, { lotw: true, qsl: true, eqsl: false }, ents);
    expect(it.map((x) => [x.label, x.status])).toEqual([
      ['Brazil', 'none'],
      ['Japan', 'C'],
      ['United States', 'W'],
    ]);
  });
});
