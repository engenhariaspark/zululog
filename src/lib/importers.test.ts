import { describe, expect, it } from 'vitest';
import { detectFormat, normDate, normTime, parseCabrillo, parseCsv } from './importers';
import { recordToQso } from './adif';

describe('CSV', () => {
  it('datas e horas', () => {
    expect(normDate('2026-12-10')).toBe('20261210');
    expect(normDate('20261210')).toBe('20261210');
    expect(normDate('10/12/2026')).toBe('20261210');
    expect(normDate('1.2.26')).toBe('20260201');
    expect(normTime('13:45')).toBe('134500');
    expect(normTime('945')).toBe('094500');
    expect(normTime('134507')).toBe('134507');
  });

  it('planilha em português com ponto e vírgula', () => {
    const csv = 'Indicativo;Data;Hora UTC;Frequência;Modo;RST enviado;RST recebido;Nome;Coluna estranha\n' + 'py2xx;10/12/2026;13:45;14,074;FT8;-10;-12;João;x\n' + '"ea4 \"zz\"";;;;;;;;\n';
    const { records, ignored } = parseCsv(csv);
    expect(ignored).toEqual(['Coluna estranha']);
    const q = recordToQso(records[0])!;
    expect(q.call).toBe('PY2XX');
    expect(q.start.startsWith('2026-12-10T13:45')).toBe(true);
    expect(q.band).toBe('20m');
    expect(q.freq).toBeCloseTo(14.074);
    expect(q.rstSent).toBe('-10');
    expect(q.name).toBe('João');
    // linha sem data: não vira QSO
    expect(recordToQso(records[1])).toBeUndefined();
  });

  it('colunas com nome do ADIF, vírgula, kHz e USB', () => {
    const csv = 'CALL,QSO_DATE,TIME_ON,FREQ,MODE,POTA_REF\nPP5AB,20261201,0130,7150,USB,BR-0001\n';
    const q = recordToQso(parseCsv(csv).records[0])!;
    expect(q.band).toBe('40m');
    expect(q.mode).toBe('SSB');
    expect(q.submode).toBe('USB');
    expect(q.extra.POTA_REF).toBe('BR-0001');
  });
});

describe('Cabrillo', () => {
  const CAB = `START-OF-LOG: 3.0
CALLSIGN: PR8EP
CONTEST: CQ-WW-CW
QSO: 14025 CW 2026-11-28 1345 PR8EP         599 11     EA4XYZ        599 14     0
QSO: 21010 CW 2026-11-28 1402 PR8EP         599 11     K1ABC         599 5
QSO:  7055 PH 2026-11-28 2201 PR8EP         59  001    PY2XX         59  123
QSO:   144 PH 2026-11-28 2210 PR8EP         59  GI85   PY8AA         59  GI88
X-QSO: 14025 CW 2026-11-28 1500 PR8EP 599 11 DL1AA 599 14
END-OF-LOG:`;

  it('lê os QSOs', () => {
    const r = parseCabrillo(CAB);
    expect(r.contest).toBe('CQ-WW-CW');
    expect(r.myCall).toBe('PR8EP');
    expect(r.records).toHaveLength(4);
    const q = recordToQso(r.records[0])!;
    expect(q.call).toBe('EA4XYZ');
    expect(q.band).toBe('20m');
    expect(q.mode).toBe('CW');
    expect(q.rstSent).toBe('599');
    expect(q.extra.SRX_STRING).toBe('14');
    expect(q.extra.CONTEST_ID).toBe('CQ-WW-CW');
    const ph = recordToQso(r.records[2])!;
    expect(ph.mode).toBe('SSB');
    expect(ph.extra.SRX).toBe('123');
    expect(ph.extra.STX).toBe('1');
    const vhf = recordToQso(r.records[3])!;
    expect(vhf.band).toBe('2m');
    expect(vhf.extra.SRX_STRING).toBe('GI88');
  });

  it('formato pelo conteúdo', () => {
    expect(detectFormat('x.log', CAB)).toBe('cabrillo');
    expect(detectFormat('x.txt', '<CALL:4>PY2X <EOR>')).toBe('adif');
    expect(detectFormat('x.csv', 'call,date')).toBe('csv');
  });
});
