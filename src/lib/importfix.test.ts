import { describe, expect, it } from 'vitest';
import { parseAdif, recordToQso, writeAdif } from './adif';
import { bandOf, fromAdifMode, modeGroup, toAdifMode, toMhz } from './bands';
import { normTime, parseCabrillo, parseCsv } from './importers';
import { parseLazy } from './lazylog';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'PR8EP', start: '2026-01-01T12:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });

describe('ADIF: tamanho do campo', () => {
  const round = (c: string) => recordToQso(parseAdif(writeAdif([q({ comment: c, qth: 'Bacabal' })])).records[0])!;
  it.each(['A😀B', '😀😀😀', 'João 😀 é', 'Antena <TEST:2>OK', '<EOR> no meio', 'a < b > c', '<b>'])('ida e volta de %j', (c) => {
    expect(round(c).comment).toBe(c);
    expect(round(c).qth).toBe('Bacabal');
  });
  it('aceita contagem de letras, do Windows (emoji vale 2) e de bytes', () => {
    for (const n of [3, 4, 6]) for (const gap of [' ', '']) expect(parseAdif(`<EOH><COMMENT:${n}>A😀B${gap}<QTH:3>Rio${gap}<EOR>`).records[0], `${n}${gap}|`).toEqual({ COMMENT: 'A😀B', QTH: 'Rio' });
  });
  it('tamanho grande demais não come o campo seguinte', () => {
    expect(parseAdif('<EOH><NAME:30>Rui <QTH:3>Rio <EOR>').records[0]).toEqual({ NAME: 'Rui', QTH: 'Rio' });
  });
});

describe('modos e submodos', () => {
  it.each([
    ['PSK', 'PSK63'], ['PSK', 'QPSK31'], ['PSK', '8PSK125F'], ['PSK', 'PSK31'], ['MFSK', 'FST4'], ['MFSK', 'MFSK16'], ['MFSK', 'FT4'], ['MFSK', 'JS8'], ['MFSK', 'XYZ'],
    ['SSB', 'USB'], ['RTTY', 'ASCI'], ['OLIVIA', 'OLIVIA 8/250'], ['HELL', 'FSKHELL'], ['JT65', 'JT65B'], ['DIGITALVOICE', 'DMR'],
  ])('%s/%s volta igual', (m, s) => {
    const a = fromAdifMode(m, s);
    expect(toAdifMode(a.mode, a.submode)).toEqual({ mode: m, submode: s });
  });
});

describe('micro-ondas', () => {
  it('QO-100 e as outras bandas', () => {
    expect([2400.05, 10489.6, 902.1, 3400.1, 5760.1, 24048, 47088, 76032, 122250, 134928, 241000].map(bandOf)).toEqual(['13cm', '3cm', '33cm', '9cm', '6cm', '1.25cm', '6mm', '4mm', '2.5mm', '2mm', '1mm']);
  });
  it('MHz ou kHz sem dizer', () => {
    expect([14.074, 14074, 7150, 2400.05, 10489.6, 144174, 10136].map((n) => toMhz(n))).toEqual([14.074, 14.074, 7.15, 2400.05, 10489.6, 144.174, 10.136]);
  });
});

describe('CSV', () => {
  it('aspa sem fechar não engole as linhas seguintes', () => {
    const r = parseCsv('CALL,QSO_DATE,TIME_ON,BAND,MODE,COMMENT\nPY1AA,2026-12-10,1200,20m,CW,"sem fim\nPY2BB,2026-12-10,1201,20m,CW,ok\nPY3CC,2026-12-10,1202,20m,CW,"com ""aspas"", e vírgula"\n');
    expect(r.records.map((x) => [x.CALL, x.COMMENT])).toEqual([['PY1AA', '"sem fim'], ['PY2BB', 'ok'], ['PY3CC', 'com "aspas", e vírgula']]);
    expect(r.badQuotes).toEqual([2]);
  });
  it('quebra de linha dentro de aspas certas continua valendo; polegada no meio é letra', () => {
    const r = parseCsv('CALL;QSO_DATE;TIME_ON;BAND;MODE;COMMENT\nPY1AA;2026-12-10;1200;20m;CW;"duas\nlinhas"\nPY2BB;2026-12-10;1201;20m;CW;tubo 2" alumínio\n');
    expect(r.records.map((x) => x.COMMENT)).toEqual(['duas\nlinhas', 'tubo 2" alumínio']);
    expect(r.badQuotes).toEqual([]);
  });
  it('AM e PM', () => {
    expect(['7:00 PM', '12:05 am', '12:05 PM', '1:45:10pm', '7 PM', '13:00 PM'].map(normTime)).toEqual(['190000', '000500', '120500', '134510', '190000', '']);
    expect(recordToQso(parseCsv('CALL,datetime,BAND,MODE\nPY1AA,2026-12-10 7:00 PM,20m,CW\n').records[0])!.start).toBe('2026-12-10T19:00:00Z');
  });
  it('mês na frente só quando o arquivo mostra', () => {
    const d = (rows: string[]) => parseCsv('CALL,DATE,TIME,BAND,MODE\n' + rows.map((x) => `PY1AA,${x},1200,20m,CW`).join('\n')).records.map((r) => r.QSO_DATE);
    expect(d(['12/10/2026', '12/25/2026'])).toEqual(['20261210', '20261225']);
    expect(d(['12/10/2026', '25/12/2026'])).toEqual(['20261012', '20261225']);
  });
});

describe('Cabrillo', () => {
  const one = (fr: string, mo: string) => recordToQso(parseCabrillo(`START-OF-LOG: 3.0\nQSO: ${fr} ${mo} 2026-11-28 1345 PR8EP 599 11 EA4XYZ 599 14\n`).records[0])!;
  it('digital genérico não vira FT8', () => {
    expect(one('14074', 'DG').mode).toBe('DATA');
    expect(modeGroup('DATA')).toBe('DIGI');
  });
  it('faixas até 241 GHz', () => {
    expect(['902', '1.2G', '10G', '24G', '47G', '75G', '122G', '134G', '241G'].map((f) => one(f, 'CW').band)).toEqual(['33cm', '23cm', '3cm', '1.25cm', '6mm', '4mm', '2.5mm', '2mm', '1mm']);
  });
});

describe('LazyLog', () => {
  const p = (t: string, date = '2026-12-08') => parseLazy(t, { date, band: '40m', mode: 'SSB' });
  it('data que não existe é erro, e quem dependia dela espera a correção (0.35.1)', () => {
    const r = p('date 2026-13-01\ndate +\n1200 py2abc\ndate 31/02/2026\n');
    expect(r.errors.map((e) => e.line)).toEqual([1, 2, 3, 4]);
    expect(r.qsos).toEqual([]);
    expect(p('date 2026-13-01\ndate 2026-12-09\n1200 py2abc').qsos[0].start).toBe('2026-12-09T12:00:00Z');
  });
  it('sem data nenhuma avisa em vez de quebrar', () => {
    const r = p('date +\n1200 py2abc', '');
    expect(r.qsos).toEqual([]);
    expect(r.errors[0].msg).toContain('falta a data');
  });
});
