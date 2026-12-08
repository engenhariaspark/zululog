import { describe, expect, it } from 'vitest';
import { callIndex, isNeeded, parseFt8, worthOf } from './ft8';
import { entityMatrix } from './worked';
import type { Qso } from './types';

describe('mensagens do FT8', () => {
  it('CQ simples e com modificador', () => {
    expect(parseFt8('CQ PY2AA GG66')).toMatchObject({ cq: true, call: 'PY2AA', grid: 'GG66', to: '' });
    expect(parseFt8('CQ DX JA1XYZ PM95')).toMatchObject({ cq: true, cqMod: 'DX', call: 'JA1XYZ', grid: 'PM95' });
    expect(parseFt8('CQ POTA K1ABC FN42')).toMatchObject({ cqMod: 'POTA', call: 'K1ABC' });
    expect(parseFt8('CQ PY2AA')).toMatchObject({ call: 'PY2AA', grid: '' });
  });
  it('chamada direta, relatório e fim', () => {
    expect(parseFt8('PR8EP JA1XYZ PM95')).toMatchObject({ cq: false, to: 'PR8EP', call: 'JA1XYZ', grid: 'PM95' });
    expect(parseFt8('K1ABC PY2AA -12')).toMatchObject({ to: 'K1ABC', call: 'PY2AA', extra: '-12' });
    expect(parseFt8('K1ABC PY2AA RR73')).toMatchObject({ extra: 'RR73', grid: '' });
    expect(parseFt8('<K1ABC> PY2AA/P R-05')).toMatchObject({ to: 'K1ABC', call: 'PY2AA/P', extra: 'R-05' });
  });
  it('texto livre não vira estação', () => {
    expect(parseFt8('TNX 73 GL')).toBeNull();
    expect(parseFt8('HELLO')).toBeNull();
  });
});

describe('o que a estação vale', () => {
  const q = (call: string, band: string, mode: string, x: Partial<Qso> = {}): Qso => ({ call, band, mode, start: '2026-01-01T00:00:00Z', extra: {}, ...x });
  const log = [q('JA1AAA', '20m', 'FT8', { dxcc: 339, country: 'Japan', grid: 'PM95' }), q('PY2AA', '40m', 'FT8', { dxcc: 108, country: 'Brazil' })];
  const idx = callIndex(log);
  const base = { myCall: 'PR8EP', band: '20m', mode: 'FT8' };
  const japan = entityMatrix(log, { dxcc: 339, name: 'Japan' });
  it('me chamando vem primeiro', () => {
    expect(worthOf({ ...base, msg: parseFt8('PR8EP JA1XYZ PM95')!, matrix: japan, workedB4: false, workedEver: false, gridNew: false })).toBe('ME');
  });
  it('país novo, banda nova, grid novo, já trabalhado', () => {
    const none = entityMatrix(log, { dxcc: 1, name: 'Canada' });
    expect(worthOf({ ...base, msg: parseFt8('CQ VE1AA FN74')!, matrix: none, workedB4: false, workedEver: false, gridNew: true })).toBe('NEW_ONE');
    expect(worthOf({ ...base, band: '40m', msg: parseFt8('CQ JA1XYZ PM95')!, matrix: japan, workedB4: false, workedEver: false, gridNew: true })).toBe('NEW_BAND');
    expect(worthOf({ ...base, msg: parseFt8('CQ JA1XYZ QM05')!, matrix: japan, workedB4: false, workedEver: false, gridNew: !idx.grids.has('QM05|20m') })).toBe('NEW_GRID');
    expect(worthOf({ ...base, msg: parseFt8('CQ JA1BBB PM95')!, matrix: japan, workedB4: false, workedEver: false, gridNew: false })).toBe('NEW_CALL');
    expect(worthOf({ ...base, msg: parseFt8('CQ JA1AAA PM95')!, matrix: japan, workedB4: idx.b4.has('JA1AAA|20m|FT8'), workedEver: true, gridNew: false })).toBe('B4');
    expect(isNeeded('NEW_GRID')).toBe(true);
    expect(isNeeded('B4')).toBe(false);
  });
});
