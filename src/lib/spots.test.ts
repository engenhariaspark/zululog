import { describe, expect, it } from 'vitest';
import { addSpot, spotMode, toSpotItem } from './spots';

describe('spots', () => {
  it('modo pelo comentário', () => {
    expect(spotMode(14025, 'CW 559')).toBe('CW');
    expect(spotMode(14200, 'USB tnx qso')).toBe('SSB');
    expect(spotMode(14080, 'RTTY contest')).toBe('RTTY');
  });
  it('modo pela frequência', () => {
    expect(spotMode(14074.5, '')).toBe('FT8');
    expect(spotMode(7048, '')).toBe('FT4');
    expect(spotMode(7010, '')).toBe('CW');
    expect(spotMode(7150, '')).toBe('SSB');
    expect(spotMode(28495, '')).toBe('SSB');
  });
  it('troca o spot repetido pelo mais novo', () => {
    const a = toSpotItem({ spotter: 'W3LPL', freqKhz: 14025, call: 'ja1xyz', comment: '', time: '2130' }, 1)!;
    const b = toSpotItem({ spotter: 'K1TTT', freqKhz: 14025.4, call: 'JA1XYZ', comment: 'up', time: '2131' }, 2)!;
    const c = toSpotItem({ spotter: 'K1TTT', freqKhz: 7025, call: 'JA1XYZ', comment: '', time: '2131' }, 3)!;
    let l = addSpot([], a);
    l = addSpot(l, b);
    l = addSpot(l, c);
    expect(l.map((s) => [s.band, s.spotter])).toEqual([
      ['40m', 'K1TTT'],
      ['20m', 'K1TTT'],
    ]);
  });
  it('fora das bandas é ignorado', () => {
    expect(toSpotItem({ spotter: 'X', freqKhz: 1000, call: 'AA1A', comment: '', time: '' })).toBeUndefined();
  });
});
