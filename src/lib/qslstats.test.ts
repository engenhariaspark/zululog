import { describe, expect, it } from 'vitest';
import { markReceived, qslSummary } from './qslstats';
import type { Qso } from './types';

const q = (x: Partial<Qso>): Qso => ({ call: 'PY2AA', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...x });

describe('QSL Manager', () => {
  it('conta enviados, pendentes e confirmados', () => {
    const log = [
      q({ qslSent: 'Y', qslRcvd: 'Y', lotwSent: 'Y', lotwRcvd: 'Y' }),
      q({ qslSent: 'R', eqslSent: 'Y', eqslRcvd: 'Y', extra: { CLUBLOG_QSO_UPLOAD_STATUS: 'Y' } }),
      q({ qslRcvd: 'Y', extra: { QRZCOM_QSO_UPLOAD_STATUS: 'Y', QRZCOM_QSO_DOWNLOAD_STATUS: 'Y' } }),
      q({}),
    ];
    const [papel, lotw, eqsl, club, qrz] = qslSummary(log);
    expect(papel).toMatchObject({ sent: 1, pending: 2, confirmed: 2 });
    expect(lotw).toMatchObject({ sent: 1, pending: 3, confirmed: 1 });
    expect(eqsl).toMatchObject({ sent: 1, pending: 3, confirmed: 1 });
    expect(club).toMatchObject({ sent: 1, pending: 3, confirmed: undefined });
    expect(qrz).toMatchObject({ sent: 1, pending: 3, confirmed: 1 });
  });
  it('marca cartão recebido com a data', () => {
    const r = markReceived(q({}), new Date('2026-12-08T12:00:00Z'));
    expect(r.qslRcvd).toBe('Y');
    expect(r.extra.QSL_RDATE).toBe('20261208');
  });
});
