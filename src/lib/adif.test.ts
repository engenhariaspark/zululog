import { describe, expect, it } from 'vitest';
import { dupKey, parseAdif, recordToQso, writeAdif } from './adif';

const SAMPLE = `Exportado pelo Log4OM
<ADIF_VER:5>3.1.4 <PROGRAMID:6>Log4OM <EOH>
<CALL:5>PY2XB <QSO_DATE:8>20261201 <TIME_ON:6>213005 <BAND:3>20m <MODE:3>SSB <SUBMODE:3>USB
<FREQ:9>14.205000 <RST_SENT:2>59 <RST_RCVD:2>57 <NAME:7>José Sá <DXCC:3>108 <COUNTRY:6>Brazil
<LOTW_QSL_RCVD:1>Y <APP_LOG4OM_X:3>abc <EOR>
<call:6>JA1ABC <qso_date:8>20261202 <time_on:4>0915 <mode:4>MFSK <submode:3>FT4 <freq:6>21.140 <EOR>
`;

describe('ADIF', () => {
  const f = parseAdif(SAMPLE);
  it('separa cabeçalho e registros', () => {
    expect(f.header.PROGRAMID).toBe('Log4OM');
    expect(f.records).toHaveLength(2);
  });
  it('converte para QSO', () => {
    const q = recordToQso(f.records[0])!;
    expect(q.call).toBe('PY2XB');
    expect(q.start).toBe('2026-12-01T21:30:05Z');
    expect(q.mode).toBe('SSB');
    expect(q.submode).toBe('USB');
    expect(q.name).toBe('José Sá');
    expect(q.lotwRcvd).toBe('Y');
    expect(q.extra.APP_LOG4OM_X).toBe('abc');
  });
  it('FT4 vem como MFSK/FT4 e a banda sai da frequência', () => {
    const q = recordToQso(f.records[1])!;
    expect(q.mode).toBe('FT4');
    expect(q.band).toBe('15m');
    expect(q.start).toBe('2026-12-02T09:15:00Z');
  });
  it('ida e volta mantém os campos', () => {
    const qs = f.records.map((r) => recordToQso(r)!);
    const back = parseAdif(writeAdif(qs)).records.map((r) => recordToQso(r)!);
    expect(back).toHaveLength(2);
    expect(back[0].name).toBe('José Sá');
    expect(back[0].extra.APP_LOG4OM_X).toBe('abc');
    expect(back[1].mode).toBe('FT4');
    expect(writeAdif(qs)).toContain('<MODE:4>MFSK <SUBMODE:3>FT4');
  });
  it('aceita tamanho contado em bytes (acentos em UTF-8)', () => {
    // "José Sá" tem 7 caracteres e 9 bytes
    const t = '<EOH><CALL:4>PY1A <QSO_DATE:8>20260101 <TIME_ON:4>1200 <NAME:9>José Sá <QTH:3>Rio <EOR>';
    const q = recordToQso(parseAdif(t).records[0])!;
    expect(q.name).toBe('José Sá');
    expect(q.qth).toBe('Rio');
  });
  it('chave de repetido ignora os segundos', () => {
    expect(dupKey({ call: 'A', start: '2026-01-01T12:00:59Z', band: '20m', mode: 'CW' })).toBe(
      dupKey({ call: 'A', start: '2026-01-01T12:00:01Z', band: '20m', mode: 'CW' }),
    );
  });
});

describe('banda vazia no ADIF', () => {
  it('usa a frequência quando BAND vem vazio', () => {
    const r = parseAdif('<EOH><CALL:4>PY8A<QSO_DATE:8>20261201<TIME_ON:4>1200<BAND:0><FREQ:6>14.074<MODE:3>FT8<EOR>').records[0];
    expect(recordToQso(r)?.band).toBe('20m');
  });
});

describe('datas e horários ADIF', () => {
  const record = { CALL: 'PY8A', QSO_DATE: '20261231', TIME_ON: '235505', BAND: '40m', MODE: 'CW' };

  it('não inventa nem exporta um horário de fim ausente', () => {
    const q = recordToQso({ ...record, QSO_DATE_OFF: '20270101' })!;
    expect(q.end).toBeUndefined();
    const [saved] = parseAdif(writeAdif([q])).records;
    expect(saved.TIME_ON).toBe('235505');
    expect(saved.TIME_OFF).toBeUndefined();
    expect(saved.QSO_DATE_OFF).toBeUndefined();
  });

  it('aceita meia-noite quando informada no arquivo', () => {
    const q = recordToQso({ ...record, TIME_ON: '0000', TIME_OFF: '000000' })!;
    expect(q.start).toBe('2026-12-31T00:00:00Z');
    expect(q.end).toBe(q.start);
  });

  it('deduz o dia seguinte quando o horário de fim cruza meia-noite sem data de fim', () => {
    const q = recordToQso({ ...record, TIME_OFF: '0100' })!;
    expect(q.end).toBe('2027-01-01T01:00:00Z');
    const [saved] = parseAdif(writeAdif([q])).records;
    expect(saved.QSO_DATE_OFF).toBe('20270101');
    expect(saved.TIME_OFF).toBe('010000');
  });

  it('respeita a data de fim explícita, inclusive em QSOs que duram mais de 24 h', () => {
    expect(recordToQso({ ...record, QSO_DATE_OFF: '20270102', TIME_OFF: '010030' })?.end)
      .toBe('2027-01-02T01:00:30Z');
  });

  it.each(['', '2400', '1260', '120060', '12000', '12:00'])('rejeita o início inválido %j', (time) => {
    expect(recordToQso({ ...record, TIME_ON: time })).toBeUndefined();
  });

  it('rejeita um início ausente em vez de assumir meia-noite', () => {
    const { TIME_ON: _, ...noTime } = record;
    expect(recordToQso(noTime)).toBeUndefined();
  });

  it('valida o calendário, inclusive anos bissextos', () => {
    expect(recordToQso({ ...record, QSO_DATE: '20260231' })).toBeUndefined();
    expect(recordToQso({ ...record, QSO_DATE: '20260229' })).toBeUndefined();
    expect(recordToQso({ ...record, QSO_DATE: '20240229' })?.start).toBe('2024-02-29T23:55:05Z');
  });

  it('preserva o QSO quando o fim é inválido ou contradiz a data explícita', () => {
    expect(recordToQso({ ...record, TIME_OFF: '2561' })?.end).toBeUndefined();
    expect(recordToQso({ ...record, QSO_DATE_OFF: '20261230', TIME_OFF: '0100' })?.end).toBeUndefined();
  });
});
