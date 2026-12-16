import { describe, expect, it } from 'vitest';
import { parseAdif } from './adif';
import { applyConfirmations, parseConfirmations } from './qsl';
import { adifLine, clublogBatchItems, clublogFail, clublogFileOutcome, clublogLogPath, clublogSent, clublogTokenOk, clublogUpload, clublogUserAgent, qrzlogConfirmedAdif, qrzlogInsertOk, qrzlogReason, qrzlogReply, qrzlogSent } from './online';
import type { Qso } from './types';

const qso = (over: Partial<Qso> = {}): Qso => ({
  id: 1,
  call: 'EA8TL',
  start: '2026-12-01T21:15:00Z',
  band: '20m',
  mode: 'SSB',
  submode: 'USB',
  freq: 14.2,
  rstSent: '59',
  rstRcvd: '57',
  extra: {},
  ...over,
});

describe('ADIF de um QSO para o QRZ', () => {
  it('leva o indicativo da estação e tira campos de outros serviços', () => {
    const l = adifLine(qso({ extra: { CLUBLOG_QSO_UPLOAD_STATUS: 'Y', APP_LOG4OM_X: '1', STATE: 'GC' } }), 'pr8ep');
    expect(l).toContain('<CALL:5>EA8TL');
    expect(l).toContain('<STATION_CALLSIGN:5>PR8EP');
    expect(l).toContain('<STATE:2>GC');
    expect(l).not.toContain('CLUBLOG');
    expect(l).not.toContain('APP_');
    expect(l.endsWith('<EOR>')).toBe(true);
    const r = parseAdif(l).records[0];
    expect(r.QSO_DATE).toBe('20261201');
    expect(r.TIME_ON).toBe('211500');
  });
  it('não troca o indicativo que o QSO já tem', () => {
    expect(adifLine(qso({ stationCall: 'PR8EP/P' }), 'PR8EP')).toContain('<STATION_CALLSIGN:7>PR8EP/P');
  });
});

describe('respostas do QRZ Logbook', () => {
  it('INSERT aceito', () => {
    const r = qrzlogReply('RESULT=OK&LOGID=130877825&COUNT=1');
    expect(r).toMatchObject({ RESULT: 'OK', LOGID: '130877825', COUNT: '1' });
    expect(qrzlogInsertOk(r)).toBe('ok');
  });
  it('duplicado conta como enviado', () => {
    const r = qrzlogReply('RESULT=FAIL&REASON=Unable to add QSO to database: duplicate&EXTENDED=');
    expect(qrzlogInsertOk(r)).toBe('dup');
  });
  it('chave errada vira mensagem em português', () => {
    const r = qrzlogReply('RESULT=AUTH&REASON=invalid api key XXXX&EXTENDED=');
    expect(qrzlogInsertOk(r)).toBe('erro');
    expect(qrzlogReason(r)).toMatch(/chave de API/);
  });
  it('FETCH com ADIF em &lt;&gt; e só os confirmados', () => {
    const adif =
      '&lt;call:5&gt;EA8TL&lt;qso_date:8&gt;20261201&lt;time_on:4&gt;2116&lt;band:3&gt;20m&lt;mode:3&gt;SSB' +
      '&lt;app_qrzlog_logid:3&gt;101&lt;app_qrzlog_status:1&gt;C&lt;app_qrzlog_qsldate:8&gt;20261203&lt;eor&gt;\n' +
      '&lt;call:4&gt;K1AA&lt;qso_date:8&gt;20261202&lt;time_on:4&gt;1000&lt;band:3&gt;40m&lt;mode:2&gt;CW' +
      '&lt;app_qrzlog_logid:3&gt;102&lt;app_qrzlog_status:1&gt;N&lt;eor&gt;';
    const r = qrzlogReply(`RESULT=OK&COUNT=2&LOGIDS=101,102&ADIF=${adif}`);
    expect(r.COUNT).toBe('2');
    const page = qrzlogConfirmedAdif(r.ADIF);
    expect(page.total).toBe(2);
    expect(page.maxLogId).toBe(102);
    const confs = parseConfirmations(page.adif, 'qrz');
    expect(confs).toHaveLength(1);
    expect(confs[0].call).toBe('EA8TL');
    expect(confs[0].date).toBe('20261203');

    const log = [qso(), qso({ id: 2, call: 'K1AA', start: '2026-12-02T10:00:00Z', band: '40m', mode: 'CW' })];
    const { changed, unmatched } = applyConfirmations(log, confs, 'qrz');
    expect(unmatched).toBe(0);
    expect(changed).toHaveLength(1);
    expect(changed[0].extra.QRZCOM_QSO_DOWNLOAD_STATUS).toBe('Y');
    expect(changed[0].extra.QRZCOM_QSO_DOWNLOAD_DATE).toBe('20261203');
    expect(qrzlogSent(changed[0])).toBe(true);
  });
  it('ADIF do FETCH codificado como URL também é lido', () => {
    const r = qrzlogReply('RESULT=OK&COUNT=1&ADIF=%3Ccall%3A4%3EK1AA%3Ceor%3E');
    expect(r.ADIF).toBe('<call:4>K1AA<eor>');
  });
});

describe('ClubLog', () => {
  it('lê o que já foi enviado pelo Log4OM', () => {
    expect(clublogSent(qso({ extra: { CLUBLOG_QSO_UPLOAD_STATUS: 'Y' } }))).toBe(true);
    expect(clublogSent(qso({ extra: { CLUBLOG_QSO_UPLOAD_STATUS: 'M' } }))).toBe(false);
    expect(clublogSent(qso())).toBe(false);
  });
  it('confere o token e monta o User-Agent com o indicativo', () => {
    expect(clublogTokenOk(' cl_abc123 ')).toBe(true);
    expect(clublogTokenOk('0beec7b5ea3f0fdbc95d0dd47f3c5bc275da8a33')).toBe(false);
    expect(clublogTokenOk('cl_')).toBe(false);
    expect(clublogUserAgent('0.24.0', 'pr8ep')).toBe('ZuluLog/0.24.0 (PR8EP)');
    expect(clublogLogPath('vp8/g7vjr')).toBe('/logs/VP8/G7VJR');
  });
  it('para de vez em 401/403/404 e espera no 429', () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    expect(clublogFail(401, '{"error":{"code":"unauthorized","message":"x","details":null}}', null, now).stop).toBe('token');
    const f403 = clublogFail(403, '{"error":{"code":"forbidden","message":"Callsign not on this account","details":null}}', null, now);
    expect(f403.stop).toBe('token');
    expect(f403.message).toBe('Callsign not on this account (403)');
    expect(clublogFail(404, '', null, now).stop).toBe('token');
    const w = clublogFail(429, '{"error":{"code":"rate_limited","message":"","details":{"retry_after":120}}}', null, now);
    expect(w).toMatchObject({ stop: 'wait', until: now + 120_000 });
    expect(clublogFail(429, '', '300', now).until).toBe(now + 300_000);
    expect(clublogFail(444, '', null, now).until).toBe(Date.UTC(2026, 11, 11));
    expect(clublogFail(0, '', null, now).stop).toBe('wait');
    expect(clublogFail(500, '', null, now)).toMatchObject({ stop: 'wait', until: now + 15 * 60_000 });
    expect(clublogFail(422, '{"error":{"code":"unprocessable","message":"Bad band","details":null}}', null, now)).toMatchObject({ stop: 'run', message: 'Bad band (422)' });
  });
  it('lê o resultado de cada QSO do lote', () => {
    const items = clublogBatchItems(
      JSON.stringify({
        results: [
          { status: 'created', qsoid: 123, message: 'OK' },
          { status: 'duplicate', qsoid: 456, message: 'Duplicate' },
          { status: 'rejected', qsoid: null, message: 'Invalid callsign' },
          { status: 'created', qsoid: null, message: 'QSO dropped' },
        ],
      }),
    );
    expect(items.map((i) => i.ok)).toEqual([true, true, false, false]);
    expect(items[0].qsoid).toBe('123');
    expect(items[2]).toMatchObject({ qsoid: '', message: 'Invalid callsign' });
    expect(clublogBatchItems('{"results":[{"status":"created","qsoid":null,"test_mode":true}]}')[0].test).toBe(true);
    expect(clublogBatchItems('não é json')).toEqual([]);
  });
  it('lê a situação do arquivo na fila', () => {
    expect(clublogUpload('{"upload_id":77,"status":"queued"}')).toMatchObject({ id: '77', finished: false });
    expect(clublogUpload('{"upload_id":77,"status":"finished","accepted":10,"duplicates":2,"faults":1}')).toMatchObject({ finished: true, accepted: 10, duplicates: 2, faults: 1 });
    expect(clublogUpload('{"upload_id":null,"status":"test"}')).toMatchObject({ id: '', status: 'test' });
  });
});

describe('ClubLog: arquivo com recusados', () => {
  const st = (accepted: number, duplicates: number, faults: number) => clublogUpload(JSON.stringify({ upload_id: 1, status: 'finished', accepted, duplicates, faults }));
  it('só marca o arquivo inteiro quando entraram todos', () => {
    expect(clublogFileOutcome(st(600, 0, 0), 600)).toBe('all');
    expect(clublogFileOutcome(st(400, 200, 0), 600)).toBe('all');
  });
  it('um recusado no meio manda conferir QSO a QSO', () => {
    expect(clublogFileOutcome(st(599, 0, 1), 600)).toBe('check');
    expect(clublogFileOutcome(st(598, 0, 0), 600)).toBe('check');
  });
  it('tudo recusado: ninguém é marcado', () => {
    expect(clublogFileOutcome(st(0, 0, 600), 600)).toBe('none');
  });
});
