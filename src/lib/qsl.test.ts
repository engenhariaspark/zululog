import { describe, expect, it } from 'vitest';
import { applyConfirmations, eqslAdif, eqslDownloadLink, eqslErrorPt, eqslReply, eqslResult, eqslSettle, matchConfirmation, parseConfirmations } from './qsl';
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

// respostas reais do ImportADIF.cfm (conta de teste TEST-SWL, 12/12/2026)
const HEAD = '<HTML><HEAD><TITLE>eQSL</TITLE></HEAD><BODY><!-- Reply form eQSL.cc ADIF Real-time Interface -->';
const OK1 = HEAD + '<CENTER>Result: 1 out of 1 records added<BR>Information: From: TEST-SWL To: PY1ZZ Date: 20261201 Time: 1234 Band: 20M Mode: SSB RST: 59<BR>Caution: ProgramID or Logger not found<BR></CENTER></BODY></HTML>';
const ZERO = HEAD + 'Warning: Y=2026 M=12 D=01 PY1ZZ 20M SSB Bad record: Duplicate<BR>Warning: Y=2026 M=12 D=01 PY1ZX 20M Bad Mode: XXXX<BR>Result: 0 out of 2 records added<BR></BODY></HTML>';
const FUT = HEAD + 'Warning: Bad QSO Date: 20301201<BR>Warning: QSO Date/Time in Future: Y=2030 M=12 D=01 Time: 1234<BR>Result: 0 out of 1 records added</BODY></HTML>';
const PSWD = HEAD + 'Error: No match on eQSL_User/eQSL_Pswd for date 20261201 12:34<BR></BODY></HTML>';
const NICK = HEAD + 'Error: No match on APP_EQSL_QTH_NICKNAME: NAOEXIS<BR></BODY></HTML>';

describe('resposta do envio ao eQSL', () => {
  const a = q({ call: 'PY1ZZ', start: '2026-12-01T12:34:00Z' });
  const b = q({ call: 'PY1ZX', start: '2026-12-01T13:00:00Z', mode: 'XXXX' });
  it('tudo aceito', () => {
    const r = eqslReply(OK1);
    expect(r).toMatchObject({ added: 1, total: 1, dups: 0 });
    expect(r.error).toBeUndefined();
    expect(eqslSettle([a], r)).toMatchObject({ sent: [a], rejected: [], sure: true });
  });
  it('0 aceitos com avisos: não é sucesso e o recusado continua pendente', () => {
    const r = eqslReply(ZERO);
    expect(r).toMatchObject({ added: 0, total: 2, dups: 1 });
    const st = eqslSettle([a, b], r);
    expect(st.sure).toBe(true);
    expect(st.sent).toEqual([a]); // duplicado = já está no eQSL
    expect(st.rejected.map((x) => x.q)).toEqual([b]);
    expect(st.rejected[0].why).toContain('modo não aceito');
    expect(st.rejected[0].why).toContain('XXXX');
  });
  it('data no futuro', () => {
    const f = q({ call: 'PY1ZZ', start: '2030-12-01T12:34:00Z' });
    const st = eqslSettle([f], eqslReply(FUT));
    expect(st.sent).toEqual([]);
    expect(st.rejected).toHaveLength(1);
  });
  it('sem saber quem foi recusado: não marca ninguém além dos duplicados', () => {
    const r = eqslReply(HEAD + 'Warning: algo estranho<BR>Result: 1 out of 2 records added');
    const st = eqslSettle([a, b], r);
    expect(st.sure).toBe(false);
    expect(st.sent).toEqual([]);
  });
  it('erro de senha ou data fora do QTH: diz em português e guarda o original', () => {
    const r = eqslReply(PSWD);
    expect(r.errorAt).toEqual({ date: '20261201', time: '1234' });
    const msg = eqslErrorPt(r.error!);
    expect(msg).toContain('01/12/2026');
    expect(msg).toContain('senha');
    expect(msg).toContain('No match on eQSL_User/eQSL_Pswd');
  });
  it('apelido do QTH errado', () => {
    const msg = eqslErrorPt(eqslReply(NICK).error!);
    expect(msg).toContain('"NAOEXIS"');
    expect(msg).toContain('apelido do QTH');
  });
  it('resposta sem Result nem Error vira erro', () => {
    expect(eqslResult('<html>Manutenção</html>').error).toBe('Manutenção');
  });
});

describe('confirmação que serve a dois QSOs', () => {
  const conf = { call: 'W1AW', start: '2026-11-30T12:05:00Z', band: '20m', mode: 'FT8', fields: {} };
  const a = q({ id: 1, call: 'W1AW', start: '2026-11-30T12:04:00Z', mode: 'FT8' });
  const b = q({ id: 2, call: 'W1AW', start: '2026-11-30T12:06:00Z', mode: 'FT8' });
  it('empate fica pendente, em qualquer ordem da lista', () => {
    for (const log of [[a, b], [b, a]]) {
      const r = applyConfirmations(log, [conf], 'lotw');
      expect(r.changed).toHaveLength(0);
      expect(r.unmatched).toBe(1);
      expect(r.missing[0].ambiguous).toBe(true);
    }
  });
  it('o mais perto no horário continua valendo', () => {
    expect(matchConfirmation([a, b], { ...conf, start: '2026-11-30T12:05:30Z' })).toBe(b);
  });
  it('desempata pelo indicativo igual e pelo modo igual', () => {
    const p = { ...a, call: 'W1AW/P' };
    const ft4 = { ...a, mode: 'FT4' };
    expect(matchConfirmation([p, b], conf)).toBe(b);
    expect(matchConfirmation([ft4, b], conf)).toBe(b);
  });
  it('o mesmo QSO gravado duas vezes ainda é confirmado', () => {
    expect(matchConfirmation([a, { ...a, id: 3 }], conf)).toBe(a);
  });
});
