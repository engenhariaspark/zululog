import { describe, expect, it } from 'vitest';
import { confirmationReport } from './confreport';
import { applyConfirmations } from './qsl';
import type { Qso } from './types';

const q = (id: number, call: string, band: string, mode: string, dxcc: number, extra: Partial<Qso> = {}): Qso =>
  ({ id, call, start: `2026-12-0${id}T10:00:00Z`, band, mode, dxcc, country: 'X', extra: {}, ...extra }) as Qso;

describe('confirmationReport', () => {
  const log = [
    q(1, 'JA1AA', '20m', 'FT8', 339, { lotwRcvd: 'Y' }), // Japão já confirmado em 20m digital
    q(2, 'JA1BB', '40m', 'CW', 339),
    q(3, 'EA4CC', '20m', 'SSB', 281),
    q(4, 'EA4DD', '20m', 'SSB', 281),
  ];

  it('marca país, banda e modo confirmados pela primeira vez', () => {
    const confs = [
      { call: 'JA1BB', start: '2026-12-02T10:01:00Z', band: '40m', mode: 'CW', fields: {} },
      { call: 'EA4CC', start: '2026-12-03T10:00:00Z', band: '20m', mode: 'SSB', fields: {} },
      { call: 'EA4DD', start: '2026-12-04T10:00:00Z', band: '20m', mode: 'SSB', fields: {} },
      { call: 'JA1AA', start: '2026-12-01T10:00:00Z', band: '20m', mode: 'FT8', fields: {} }, // já estava
      { call: 'ZZ9ZZ', start: '2026-12-05T10:00:00Z', band: '10m', mode: 'FT8', fields: {} }, // não está no log
    ];
    const r0 = applyConfirmations(log, confs, 'lotw');
    expect(r0.fresh.map((x) => x.call)).toEqual(['JA1BB', 'EA4CC', 'EA4DD']);
    expect(r0.missing.map((x) => x.call)).toEqual(['ZZ9ZZ']);
    const r = confirmationReport('lotw', log, r0.fresh, r0.missing);
    expect(r.rows.map((x) => [x.qso.call, x.tags])).toEqual([
      ['JA1BB', ['banda', 'modo']],
      ['EA4CC', ['dxcc', 'banda', 'modo']],
      ['EA4DD', []],
    ]);
    expect([r.newDxcc, r.newBand, r.newMode]).toEqual([1, 2, 2]);
  });

  it('eQSL lista o QSO mas não conta para o DXCC', () => {
    const confs = [{ call: 'EA4CC', start: '2026-12-03T10:00:00Z', band: '20m', mode: 'SSB', fields: {} }];
    const r0 = applyConfirmations(log, confs, 'eqsl');
    const r = confirmationReport('eqsl', log, r0.fresh);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].tags).toEqual([]);
  });
});
