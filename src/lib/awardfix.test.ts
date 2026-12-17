import { describe, expect, it } from 'vitest';
import { AWARDS, awardBands, awardProgress, awardTotals, computeAward, findAward } from './awards';
import { confirmationReport } from './confreport';
import { customItems, newCustomAward, parseRefText, refsToText } from './customawards';
import { dxccCount } from './needed';
import { eqslPending, lotwPending } from './online';
import { applyConfirmations, matchConfirmation, parseConfirmations } from './qsl';
import { parseRefList } from './reflists';
import { awardReport, awardReportCsv, awardReportHtml, logbookHtml } from './reports';
import { fmtMhz } from './bands';
import { buildWebPage, webOptions } from './webpage';
import { alertFor, matrixIndex, totals } from './worked';
import type { Entity, Qso, Station } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'PY2AA', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'CW', extra: {}, ...p });
const BR = { name: 'Brazil', dxcc: 108, prefix: 'PY', cont: 'SA', cqz: 11, ituz: 15, lat: 0, lon: 0, tz: 0 } as Entity;
const st = { call: 'PR8EP', name: '', qth: '', grid: 'GI85' } as Station;
const dxcc = findAward('dxcc')!;

describe('uma entidade só, com número ou só com o nome', () => {
  const log = [q({ dxcc: 108, country: 'Brazil' }), q({ country: 'BRAZIL', band: '40m' })];
  it('diploma, totais e o que falta', () => {
    const rows = computeAward(dxcc, log, dxcc.confirm).filter((i) => i.qsos);
    expect(rows.map((r) => [r.key, r.qsos, Object.keys(r.bands)])).toEqual([['108', 2, ['20m', '40m']]]);
    expect(totals(log).dxccWorked).toBe(1);
    // só o nome no log inteiro: a base de países dá o número
    expect(computeAward(dxcc, [log[1]], dxcc.confirm, [BR]).filter((i) => i.qsos).map((r) => r.key)).toEqual(['108']);
    expect(dxccCount([log[1]], [BR]).worked).toBe(1);
    expect(awardReport(dxcc, log, dxcc.confirm, false)).toHaveLength(1);
  });
  it('sem banda nova falsa no cluster', () => {
    const m = matrixIndex(log)(BR);
    expect(m.qsos).toBe(2);
    expect(alertFor(m, '40m', 'CW')).toBe('WORKED');
    expect(alertFor(m, '20m', 'CW')).toBe('WORKED');
    expect(alertFor(m, '15m', 'CW')).toBe('NEW_BAND');
  });
});

describe('satélite é outro diploma', () => {
  const log = [q({ dxcc: 291, country: 'United States', band: '70cm', lotwRcvd: 'Y', extra: { PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } })];
  it('não entra no DXCC comum e entra no DXCC Satélite', () => {
    expect(computeAward(dxcc, log, dxcc.confirm)).toEqual([]);
    expect(totals(log)).toEqual({ qsos: 1, dxccWorked: 0, dxccConfirmed: 0 });
    expect(computeAward('dxccsat', log, dxcc.confirm).map((i) => [i.key, i.status])).toEqual([['291', 'C']]);
    expect(confirmationReport('lotw', [], log).newDxcc).toBe(0);
    expect(alertFor(matrixIndex(log)({ dxcc: 291, name: 'United States' }), '20m', 'CW')).toBe('NEW_ONE');
  });
});

describe('VUCC por banda', () => {
  const vucc = findAward('vucc')!;
  const grids = (n: number, band: string, from = 0) => Array.from({ length: n }, (_, i) => q({ band, grid: `GI${String(from + i).padStart(2, '0')}`, lotwRcvd: 'Y' }));
  const prog = (log: Qso[]) => awardProgress(vucc, awardTotals(computeAward(vucc, log, vucc.confirm), awardBands(vucc)));
  it('50 em 6 m mais 50 em 2 m não completam nada', () => {
    expect(prog([...grids(50, '6m'), ...grids(50, '2m', 50)])).toMatchObject({ have: 50, goal: 100, pct: 50 });
  });
  it('a banda mais perto da meta é a que aparece, e 33 cm conta', () => {
    expect(prog([...grids(50, '6m'), ...grids(20, '33cm')])).toMatchObject({ band: '33cm', have: 20, goal: 25 });
    expect(prog([])).toMatchObject({ have: 0, goal: 100, pct: 0 });
  });
  it('os outros continuam pela meta geral', () => expect(awardProgress(AWARDS[0], { confirmed: 50, perBand: {} })).toMatchObject({ have: 50, goal: 100, pct: 50 }));
});

describe('diploma do usuário com condado', () => {
  const c = (refs: [string, string][]) => ({ ...newCustomAward(), field: 'CNTY', refs });
  const la = q({ extra: { CNTY: 'CA, Los Angeles' } });
  it('um QSO conta um item', () => {
    expect(customItems(c([['CA,LOS ANGELES', ''], ['LOS ANGELES', '']]), la).map((i) => i.key)).toEqual(['CA,LOS ANGELES']);
    expect(customItems(c([['LOS ANGELES', '']]), la).map((i) => i.key)).toEqual(['LOS ANGELES']);
    expect(customItems(c([]), la).map((i) => i.key)).toEqual(['CA,LOS ANGELES']);
    expect(customItems({ ...c([]), field: 'SIG_INFO' }, q({ extra: { SIG_INFO: 'A1,B2' } })).map((i) => i.key)).toEqual(['A1', 'B2']);
  });
  it('lista colada', () => {
    expect(parseRefText('CA,Los Angeles\nCA,Orange', 'CNTY').map((r) => r[0])).toEqual(['CA,LOS ANGELES', 'CA,ORANGE']);
    expect(parseRefText('"CA,Los Angeles";LA\nCA,Orange;Laranja')).toEqual([['CA,LOS ANGELES', 'LA'], ['CA,ORANGE', 'Laranja']]);
    expect(parseRefText('MA,Maranhão\nPI\tPiauí\nRJ')).toEqual([['MA', 'Maranhão'], ['PI', 'Piauí'], ['RJ', '']]);
    const refs: [string, string][] = [['CA,ORANGE', ''], ['CA,KERN', 'Kern'], ['MA', 'Maranhão']];
    expect(parseRefText(refsToText(refs))).toEqual(refs);
  });
});

describe('confirmações', () => {
  const sat = (id: number, time: string, name: string) => q({ id, start: `2026-12-01T${time}:00Z`, band: '70cm', mode: 'FM', extra: { PROP_MODE: 'SAT', SAT_NAME: name } });
  const adif = (x: string) => `<EOH><CALL:5>PY2AA<QSO_DATE:8>20261201<TIME_ON:4>1206<BAND:4>70cm<MODE:2>FM<QSL_RCVD:1>Y${x}<EOR>`;
  const [ao] = parseConfirmations(adif('<PROP_MODE:3>SAT<SAT_NAME:5>AO-91<DXCC:3>108<CQZ:2>11<ITUZ:2>13<STATE:2>MA<COUNTRY:6>BRAZIL'), 'lotw');
  it('satélite certo, mesmo com outro mais perto no horário', () => {
    expect((matchConfirmation([sat(1, '12:06', 'SO-50'), sat(2, '12:00', 'AO-91')], ao) as Qso).id).toBe(2);
    expect(matchConfirmation([sat(1, '12:06', 'SO-50')], ao)).toBeUndefined();
    expect((matchConfirmation([sat(1, '12:00', 'ao91')], ao) as Qso).id).toBe(1);
  });
  it('terrestre e satélite na mesma banda não se trocam', () => {
    const [plain] = parseConfirmations(adif(''), 'lotw');
    const ter = q({ id: 3, start: '2026-12-01T12:00:00Z', band: '70cm', mode: 'FM' });
    expect((matchConfirmation([sat(1, '12:06', 'SO-50'), ter], plain) as Qso).id).toBe(3);
    expect((matchConfirmation([{ ...ter, start: '2026-12-01T12:06:00Z' }, sat(2, '12:00', 'AO-91')], ao) as Qso).id).toBe(2);
  });
  it('DXCC e zonas do LoTW entram só onde falta', () => {
    const [a] = applyConfirmations([sat(1, '12:06', 'AO-91')], [ao], 'lotw').changed;
    expect(a).toMatchObject({ dxcc: 108, country: 'BRAZIL', cqz: 11, ituz: 13, extra: { STATE: 'MA' } });
    const [b] = applyConfirmations([{ ...sat(1, '12:06', 'AO-91'), dxcc: 108, country: 'X', cqz: 1, ituz: 2 }], [ao], 'lotw').changed;
    expect(b).toMatchObject({ dxcc: 108, country: 'X', cqz: 1, ituz: 2 });
  });
  it('receber eQSL não marca o nosso como enviado', () => {
    const [e] = parseConfirmations(adif(''), 'eqsl');
    const [a] = applyConfirmations([q({ start: '2026-12-01T12:06:00Z', band: '70cm', mode: 'FM' })], [e], 'eqsl').changed;
    expect([a.eqslRcvd, a.eqslSent, eqslPending(a)]).toEqual(['Y', undefined, true]);
    expect([lotwPending(q({ lotwSent: 'I' })), eqslPending(q({ eqslSent: 'i' }))]).toEqual([false, false]);
  });
  it('QSO sem banda não é banda nova', () => {
    const r = confirmationReport('lotw', [], [q({ dxcc: 108, band: '', lotwRcvd: 'Y' })]);
    expect([r.newDxcc, r.newBand, r.newMode]).toEqual([1, 0, 1]);
  });
});

it('SOTA: cume que ainda não vale fica de fora', () => {
  const csv = 'SOTA Summits List (Date=16/12/2026)\nSummitCode,AssociationName,RegionName,SummitName,ValidFrom,ValidTo\nPY1/RJ-001,Brazil,Rio,Velho,01/01/2010,31/12/2099\nPY1/RJ-002,Brazil,Rio,Futuro,01/01/2027,31/12/2099\nPY1/RJ-003,Brazil,Rio,Saiu,01/01/2010,31/12/2020\n';
  expect(parseRefList('sota', csv, '2026-12-16').map((r) => r[0])).toEqual(['PY1/RJ-001']);
});

describe('mais de um indicativo próprio', () => {
  const log = [q({ stationCall: 'PR8EP', dxcc: 108, country: 'Brazil' }), q({ call: 'K1ABC', stationCall: 'PR8XYZ', dxcc: 291, country: 'United States' }), q({ call: 'LU1AA', country: 'Argentina' })];
  const opt = { title: '', recent: 10, search: false, hideTime: false, lang: 'pt' as const, station: '' };
  it('página pública só com os da estação, ou todos identificados', () => {
    const mine = buildWebPage(log, st, opt);
    expect(mine).toContain('PY2AA');
    expect(mine).toContain('LU1AA');
    expect(mine).not.toContain('K1ABC');
    expect(buildWebPage(log, st, { ...opt, station: '*' })).toMatch(/K1ABC<\/td><td>PR8XYZ/);
    expect(buildWebPage(log, st, { ...opt, station: 'PR8XYZ' })).toContain('<h1>PR8XYZ</h1>');
  });
  it('relatório e logbook dizem a estação', () => {
    const rows = awardReport(dxcc, log, dxcc.confirm, false);
    expect(awardReportCsv(rows)).toContain(';PR8XYZ');
    expect(awardReportHtml(dxcc, rows, st, '')).toContain('ESTAÇÃO');
    expect(logbookHtml(log, st, { paper: 'a4p', title: '', wide: false })).toContain('PR8XYZ');
    expect(logbookHtml([log[0]], st, { paper: 'a4p', title: '', wide: false })).not.toContain('ESTAÇÃO');
  });
  it('limite e opções estragadas', () => {
    const many = Array.from({ length: 1500 }, (_, i) => q({ call: `PY1A${i}` }));
    expect(buildWebPage(many, st, { ...opt, recent: 1500 }).match(/<td class="c">/g)).toHaveLength(1000);
    expect(webOptions('{"recent":', 'pt')).toEqual({ ...opt, recent: 50, search: true });
    expect(webOptions('{"recent":99999,"search":"x","lang":"fr"}', 'en')).toMatchObject({ recent: 1000, search: true, lang: 'en' });
  });
});

it('frequência com a precisão gravada', () => expect([14.2, 14.0741, 14.074025, 10489.6, undefined].map(fmtMhz)).toEqual(['14.200', '14.0741', '14.074025', '10489.600', '']));
