/** 0.47.0: base de países que se atualiza sozinha e país no assistente. */
import { describe, expect, it } from 'vitest';
import csv from '../data/cty.csv?raw';
import { CtyDb } from './dxcc';
import { ctyDue, emptyStation } from './settings';
import { dxccCountries, followCall, stationEntity, withCountry } from './station';

const at = (s: string) => Date.parse(s + 'T12:00:00Z');
const db = CtyDb.parse(csv);

describe('atualização mensal da base', () => {
  it.each([
    ['nova', '2026-12-07', 0, '2026-12-25', false],
    ['29 dias', '2026-12-07', 0, '2027-01-05', false],
    ['um mês', '2026-12-07', 0, '2027-01-06', true],
    ['velha, mas tentou há 2 horas', '2026-12-07', at('2027-02-01') - 7_200_000, '2027-02-01', false],
    ['velha, tentou ontem', '2026-12-07', at('2027-01-31'), '2027-02-01', true],
    ['baixada com o relógio adiantado', '2030-01-01', 0, '2027-02-01', true],
    ['tentativa com o relógio adiantado', '2026-12-07', at('2030-01-01'), '2027-02-01', true],
    ['baixada hoje, a oeste de UTC', '2027-02-02', 0, '2027-02-01', false],
  ] as const)('%s', (_n, date, last, now, due) => expect(ctyDue(date, last, at(now))).toBe(due));
});

describe('país no assistente', () => {
  it('segue o indicativo quando muda de país', () => {
    const br = followCall({ ...emptyStation }, db.lookup('PR8EP'));
    expect(br).toMatchObject({ country: 'Brazil', dxcc: '108', cqz: '11' });
    expect(followCall(br, db.lookup('DL1ABC'))).toMatchObject({ country: 'Fed. Rep. of Germany', dxcc: '230', cont: 'EU', cqz: '14' });
  });
  it('mesmo país não apaga a zona acertada à mão; indicativo desconhecido não muda nada', () => {
    const s = { ...emptyStation, country: 'Brazil', dxcc: '108', cont: 'SA', cqz: '11', ituz: '12' };
    expect(followCall(s, db.lookup('PR8EP/P')).ituz).toBe('12');
    expect(followCall(s, undefined)).toEqual(s);
  });
  it('acha o país pelo número ou, sem ele, pelo nome', () => {
    const l = dxccCountries(db.entities);
    expect(stationEntity({ dxcc: '108', country: '' }, l)?.name).toBe('Brazil');
    expect(stationEntity({ dxcc: '', country: 'Japan' }, l)?.dxcc).toBe(339);
    expect(stationEntity(emptyStation, l)).toBeUndefined();
    expect(withCountry(emptyStation, l.find((e) => e.dxcc === 339)!).cont).toBe('AS');
  });
});
