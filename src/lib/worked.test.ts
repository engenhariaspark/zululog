import { describe, expect, it } from 'vitest';
import type { Qso } from './types';
import { alertFor, callMatrix, entityMatrix, isNewGrid, qslCells, totals } from './worked';

const q = (p: Partial<Qso>): Qso => ({ call: 'X', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });
const log = [
  q({ dxcc: 291, band: '20m', mode: 'SSB', lotwRcvd: 'Y' }),
  q({ dxcc: 291, band: '40m', mode: 'FT8' }),
  q({ dxcc: 108, band: '20m', mode: 'CW' }),
];

describe('quadro de trabalhado', () => {
  const m = entityMatrix(log, { dxcc: 291, name: 'United States' });
  it('marca trabalhado e confirmado', () => {
    expect(m.cells['20m'].PHONE).toBe('confirmed');
    expect(m.cells['40m'].DIGI).toBe('worked');
    expect(m.cells['20m'].CW).toBe('none');
    expect(m.entity).toBe('confirmed');
  });
  it('alertas', () => {
    expect(alertFor(entityMatrix(log, { dxcc: 1, name: 'Canada' }), '20m', 'SSB')).toBe('NEW_ONE');
    expect(alertFor(m, '15m', 'SSB')).toBe('NEW_BAND');
    expect(alertFor(m, '20m', 'CW')).toBe('NEW_MODE');
    expect(alertFor(m, '40m', 'SSB')).toBe('NEW_SLOT');
    expect(alertFor(m, '20m', 'SSB')).toBe('CONFIRMED');
    expect(alertFor(m, '40m', 'FT4')).toBe('WORKED');
  });
  it('totais', () => {
    expect(totals(log)).toEqual({ qsos: 3, dxccWorked: 2, dxccConfirmed: 1 });
  });
});

import { matrixIndex } from './worked';
describe('matrixIndex', () => {
  it('dá o mesmo quadro que entityMatrix', () => {
    const log = [
      { call: 'JA1A', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'CW', dxcc: 339, country: 'Japan', extra: {} },
      { call: 'JA2B', start: '2026-01-02T00:00:00Z', band: '40m', mode: 'FT8', dxcc: 339, country: 'Japan', lotwRcvd: 'Y', extra: {} },
    ] as never[];
    const idx = matrixIndex(log);
    const m = idx({ dxcc: 339, name: 'Japan' });
    expect(m.cells['20m'].CW).toBe('worked');
    expect(m.cells['40m'].DIGI).toBe('confirmed');
    expect(alertFor(m, '15m', 'SSB')).toBe('NEW_BAND');
    expect(idx({ dxcc: 1, name: 'Canada' }).entity).toBe('none');
  });
});


describe('tela clássica', () => {
  const q = (call: string, band: string, mode: string, x: Partial<Qso> = {}): Qso => ({
    call, band, mode, start: '2026-01-01T00:00:00Z', dxcc: 108, country: 'Brazil', extra: {}, ...x,
  });
  const log: Qso[] = [
    q('PY2AA', '20m', 'SSB', { lotwRcvd: 'Y', grid: 'GG66' }),
    q('PY8BB', '40m', 'FT8', { extra: { QRZCOM_QSO_DOWNLOAD_STATUS: 'Y' } }),
    q('PY8BB', '20m', 'CW'),
  ];
  it('confirmações por país, banda e modo', () => {
    const c = qslCells(log, { dxcc: 108, name: 'Brazil' }, 'PY8BB', '20m', 'SSB');
    expect(c.country.LOTW).toEqual({ entity: 'confirmed', call: 'worked' });
    expect(c.country.QRZCOM).toEqual({ entity: 'confirmed', call: 'confirmed' });
    expect(c.band.QRZCOM).toEqual({ entity: 'worked', call: 'worked' });
    expect(c.mode.LOTW).toEqual({ entity: 'confirmed', call: 'none' });
  });
  it('quadro do indicativo e grid novo', () => {
    const m = callMatrix(log, 'PY8BB');
    expect(m['40m'].DIGI).toBe('worked');
    expect(m['20m'].CW).toBe('worked');
    expect(m['20m'].PHONE).toBe('none');
    expect(isNewGrid(log, 'GG66xx')).toBe(false);
    expect(isNewGrid(log, 'GG66', '40m')).toBe(true);
    expect(isNewGrid(log, 'GI85')).toBe(true);
    expect(isNewGrid(log, 'GI')).toBe(false);
  });
});
