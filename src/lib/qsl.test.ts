import { describe, expect, it } from 'vitest';
import { applyConfirmations, eqslAdif, eqslDownloadLink, eqslResult, parseConfirmations } from './qsl';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'X', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });

const LOTW = `ARRL Logbook of the World Status Report
<PROGRAMID:4>LoTW
<APP_LoTW_LASTQSL:19>2026-12-01 10:00:00
<eoh>
<CALL:6>JA1XYZ <BAND:3>20M <MODE:3>FT8 <QSO_DATE:8>20261130 <TIME_ON:6>121500 <QSL_RCVD:1>Y <QSLRDATE:8>20261201 <IOTA:6>AS-007 <eor>
<CALL:4>W1AW <BAND:3>40M <MODE:2>CW <QSO_DATE:8>20261130 <TIME_ON:4>2300 <QSL_RCVD:1>Y <QSLRDATE:8>20261201 <STATE:2>CT <eor>
<CALL:5>K1ABC <BAND:3>15M <MODE:3>SSB <QSO_DATE:8>20261130 <TIME_ON:4>1000 <QSL_RCVD:1>Y <eor>
<APP_LoTW_EOF>`;

describe('LoTW', () => {
  const log = [
    q({ id: 1, call: 'JA1XYZ', start: '2026-11-30T12:16:00Z', band: '20m', mode: 'FT8' }),
    q({ id: 2, call: 'W1AW/P', start: '2026-11-30T23:10:00Z', band: '40m', mode: 'CW' }),
    q({ id: 3, call: 'W1AW', start: '2026-11-30T23:00:00Z', band: '20m', mode: 'CW' }),
  ];
  it('lê e aplica, com tolerância de horário e /P', () => {
    const confs = parseConfirmations(LOTW, 'lotw');
    expect(confs).toHaveLength(3);
    const { changed, unmatched } = applyConfirmations(log, confs, 'lotw');
    expect(unmatched).toBe(1);
    expect(changed.map((c) => c.id).sort()).toEqual([1, 2]);
    const ja = changed.find((c) => c.id === 1)!;
    expect(ja.lotwRcvd).toBe('Y');
    expect(ja.extra.IOTA).toBe('AS-007');
    expect(changed.find((c) => c.id === 2)!.extra.STATE).toBe('CT');
    // não altera o original
    expect(log[0].lotwRcvd).toBeUndefined();
  });
  it('confirmação repetida não gera mudança', () => {
    const done = log.map((x) => (x.id === 1 ? { ...x, lotwRcvd: 'Y', lotwSent: 'Y', extra: { LOTW_QSLRDATE: '20261201', IOTA: 'AS-007' } } : x));
    const { changed } = applyConfirmations(done, parseConfirmations(LOTW, 'lotw').slice(0, 1), 'lotw');
    expect(changed).toHaveLength(0);
  });
});

describe('eQSL', () => {
  it('ADIF enxuto com apelido do QTH', () => {
    const a = eqslAdif([q({ call: 'PY2AA', rstSent: '59', comment: 'tnx' })], 'Bacabal');
    expect(a).toContain('<CALL:5>PY2AA');
    expect(a).toContain('<QSLMSG:3>tnx');
    expect(a).toContain('<APP_EQSL_QTH_NICKNAME:7>Bacabal');
    expect(a).not.toContain('COUNTRY');
  });
  it('lê a resposta', () => {
    expect(eqslResult('<HTML><BODY>Result: 3 out of 4 records added<BR>Warning: Bad record: Duplicate</BODY>')).toEqual({ added: 3, dups: 1 });
    expect(eqslResult('<b>Error: No match on eQSL_User/eQSL_Pswd</b>').error).toContain('No match');
  });
  it('acha o link do arquivo', () => {
    expect(eqslDownloadLink('<A HREF="..\\downloadedfiles\\abc123.adi">.ADI file</A>')).toBe('https://www.eqsl.cc/downloadedfiles/abc123.adi');
  });
});
