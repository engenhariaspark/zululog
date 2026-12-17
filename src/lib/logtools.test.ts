import { describe, expect, it } from 'vitest';
import { completeFromLookup, lookupCall, needsFill } from './bulkfill';
import { lotwStatus, parseLotwActivity } from './lotwact';
import { checkLog, countByKind, fixBand, looksLikeCall } from './logcheck';
import type { CallData } from './qrz';
import type { Qso } from './types';

const q = (p: Partial<Qso>): Qso => ({ call: 'PR8EP', start: '2026-01-01T12:00:00Z', band: '20m', mode: 'SSB', country: 'Brazil', dxcc: 108, extra: {}, ...p });

describe('completar pela ficha', () => {
  const d: CallData = { call: 'W1AW', name: 'Hiram Percy Maxim', qth: 'Newington', state: 'ct', county: 'Hartford County', grid: 'fn31PR', qslVia: 'buro', iota: 'na-001', source: 'QRZ.com' };

  it('preenche só o que está vazio e monta o CNTY dos EUA', () => {
    const r = completeFromLookup(q({ call: 'W1AW', dxcc: 291, name: 'Hiram' }), d);
    expect(r.fields).toEqual(['qth', 'grid', 'state', 'county', 'qslVia', 'iota']);
    expect(r.qso).toMatchObject({ name: 'Hiram', qth: 'Newington', grid: 'FN31pr', extra: { STATE: 'CT', CNTY: 'CT,Hartford', QSL_VIA: 'BURO', IOTA: 'NA-001' } });
  });

  it('não mexe no que já tem e respeita os campos escolhidos', () => {
    const full = q({ call: 'W1AW', dxcc: 291, name: 'X', qth: 'Y', grid: 'FN31', extra: { STATE: 'CT', CNTY: 'CT,Hartford', QSL_VIA: 'LOTW', IOTA: 'NA-001' } });
    expect(completeFromLookup(full, d).fields).toEqual([]);
    expect(needsFill(full)).toBe(false);
    expect(completeFromLookup(q({ call: 'W1AW', dxcc: 291 }), d, ['grid']).fields).toEqual(['grid']);
  });

  it('condado só nos EUA; estado estranho fica de fora', () => {
    const r = completeFromLookup(q({ call: 'PY8AA' }), { call: 'PY8AA', state: 'Maranhão', county: 'Bacabal', source: 'QRZ.com' });
    expect(r.fields).toEqual([]);
    expect(needsFill(q({ dxcc: 108, name: 'a', qth: 'b', grid: 'GI75', extra: { STATE: 'MA', QSL_VIA: 'x', IOTA: 'SA-001' } }))).toBe(false);
  });

  it('consulta o indicativo da pessoa', () => {
    expect(lookupCall('pr8ep/p')).toBe('PR8EP');
    expect(lookupCall('PY/W1AW')).toBe('W1AW');
  });
});

describe('atividade no LoTW', () => {
  const m = new Map(parseLotwActivity('1A0C,2026-07-27,15:21:03\nPR8EP,2026-12-10,10:00:00\nW1AW,2024-01-01,00:00:00\nlixo\n'));
  const today = new Date('2026-12-12T12:00:00Z');
  it('lê a lista da ARRL', () => expect(m.size).toBe(3));
  it('classifica pelo último envio', () => {
    expect(lotwStatus(m, 'PR8EP', today)).toEqual({ level: 'recente', date: '2026-12-10', days: 2 });
    expect(lotwStatus(m, 'PR8EP/P', today).level).toBe('recente');
    expect(lotwStatus(m, '1A0C', today).level).toBe('antigo');
    expect(lotwStatus(m, 'W1AW', today).level).toBe('parado');
    expect(lotwStatus(m, 'PY2XX', today)).toEqual({ level: 'nunca' });
  });
});

describe('conferir o log', () => {
  it('indicativos', () => {
    for (const c of ['PR8EP', 'W1AW', '4U1ITU', '3DA0XX', 'PY/W1AW', 'PR8EP/P', 'VP2M/K1ABC', '2E0ABC', 'K1A']) expect(looksLikeCall(c), c).toBe(true);
    for (const c of ['PR8', 'ABC', 'PR 8EP', '12345', '']) expect(looksLikeCall(c), c).toBe(false);
  });

  it('repetidos: grupo com o primeiro que fica', () => {
    const log = [
      q({ id: 1, start: '2026-01-01T12:00:00Z' }),
      q({ id: 2, start: '2026-01-01T12:05:00Z' }),
      q({ id: 3, start: '2026-01-01T12:12:00Z' }),
      q({ id: 4, start: '2026-01-01T13:00:00Z' }),
      q({ id: 5, start: '2026-01-01T12:01:00Z', band: '40m' }),
    ];
    const d = checkLog(log, { now: new Date('2026-12-12') }).filter((i) => i.kind === 'dup');
    expect(d.map((i) => [i.qso.id, i.group, i.keep])).toEqual([
      [1, 1, true],
      [2, 1, false],
    ]);
    // contatos de 9 em 9 minutos não são todos repetidos do primeiro
    const chain = ['12:00', '12:09', '12:18'].map((h, i) => q({ id: i + 1, start: `2026-01-01T${h}:00Z` }));
    expect(checkLog(chain, { now: new Date('2026-12-12') }).map((i) => [i.qso.id, i.keep])).toEqual([[1, true], [2, false]]);
    // a mesma pessoa por duas estações minhas não é repetido; o que não diz a estação pode ser cópia de qualquer um dos dois
    const two = [q({ id: 1, stationCall: 'PR8EP' }), q({ id: 2, stationCall: 'PR8ABC' }), q({ id: 3 })];
    expect(checkLog(two, { now: new Date('2026-12-12') }).map((i) => [i.qso.id, i.keep])).toEqual([[1, true], [3, true]]);
  });

  it('frequência, futuro, data, indicativo, grid, fim e país', () => {
    const log = [
      q({ id: 1, call: 'W1AA', freq: 7.074 }),
      q({ id: 2, call: 'W2AA', start: '2027-06-01T00:00:00Z' }),
      q({ id: 3, call: 'W3AA', start: '' }),
      q({ id: 4, call: 'PR8' }),
      q({ id: 5, call: 'W5AA', grid: 'ZZ99' }),
      q({ id: 6, call: 'W6AA', end: '2026-01-01T11:00:00Z' }),
      q({ id: 7, call: 'W7AA', country: undefined, dxcc: undefined }),
      q({ id: 8, call: 'W8AA', freq: 14.074, grid: 'GI75os', end: '2026-01-01T12:10:00Z' }),
    ];
    const c = countByKind(checkLog(log, { now: new Date('2026-12-12') }));
    expect(c).toEqual({ dup: 0, freq: 1, future: 1, old: 1, call: 1, grid: 1, end: 1, country: 1 });
    expect(fixBand(log[0])?.band).toBe('40m');
    expect(fixBand(log[7])).toBeUndefined();
  });
});
