/** 0.46.0: estação completa para uso em qualquer país. */
import { describe, expect, it } from 'vitest';
import csv from '../data/cty.csv?raw';
import { parseAdif, qsoToRecord, recordToQso } from './adif';
import { CtyDb } from './dxcc';
import { loadProfiles } from './profiles';
import { emptyStation } from './settings';
import { fillFromCall, iaruRegion, stationExtra, withCountry } from './station';

const db = CtyDb.parse(csv);
const reg = (call: string) => iaruRegion(db.lookup(call));

describe('estação internacional', () => {
  it('dono e atividade especial vão no ADIF; vazios não', () => {
    const x = stationExtra({ ...emptyStation, call: 'PR8EP', owner: 'py1aa', sig: 'Faróis', sigInfo: 'BR-12' });
    expect(x).toMatchObject({ OWNER_CALLSIGN: 'PY1AA', MY_SIG: 'Faróis', MY_SIG_INFO: 'BR-12' });
    const text = Object.entries(x).map(([k, v]) => `<${k}:${v.length}>${v}`).join('') + '<CALL:5>W1ABC<QSO_DATE:8>20261225<TIME_ON:4>1200<BAND:3>20m<MODE:2>CW<EOR>';
    expect(qsoToRecord(recordToQso(parseAdif(text).records[0])!)).toMatchObject({ OWNER_CALLSIGN: 'PY1AA', MY_SIG_INFO: 'BR-12' });
    expect(Object.keys(stationExtra(emptyStation))).toEqual([]);
  });
  it('perfil gravado antes da 0.46 ganha os campos novos em branco', () => {
    const { owner: _o, sig: _s, sigInfo: _i, ...old } = { ...emptyStation, call: 'PR8EP' };
    const p = loadProfiles(JSON.stringify({ active: 'a', list: [{ id: 'a', name: 'Casa', station: old, lotwLocation: '' }] }), emptyStation);
    expect(p.list[0].station).toMatchObject({ call: 'PR8EP', owner: '', sig: '', sigInfo: '' });
  });
  it.each([
    ['PR8EP', 2], ['W1AW', 2], ['KH6AA', 2], ['CE0YAA', 2], ['KH4AA', 2], ['DL1ABC', 1], ['ZS6AA', 1], ['UA9AA', 1], ['TA2AA', 1], ['A71AA', 1], ['4X1AA', 1], ['JT1AA', 1], ['UN7AA', 1],
    ['EP2AA', 3], ['VU2AA', 3], ['JA1AA', 3], ['BY1AA', 3], ['VK3AA', 3], ['ZL1AA', 3], ['FO5AA', 3], ['FT5XA', 3], ['AP2AA', 3], ['KH2AA', 3],
  ])('região da IARU: %s → %i', (c, r) => expect(reg(c)).toBe(r));
  it('todo país da base tem região, menos a Antártida', () => {
    expect(db.entities.filter((e) => !e.waeOnly && !iaruRegion(e)).map((e) => e.dxcc)).toEqual([13]);
  });
  it('trocar o país troca tudo junto', () => {
    const br = fillFromCall({ ...emptyStation, call: 'PR8EP' }, db.lookup('PR8EP'));
    const de = db.entities.find((e) => e.name === 'Fed. Rep. of Germany')!;
    expect(withCountry(br, de)).toMatchObject({ call: 'PR8EP', country: de.name, dxcc: '230', cont: 'EU', cqz: '14', ituz: '28' });
  });
  it('nome de país não se repete na lista', () => {
    const n = db.entities.filter((e) => !e.waeOnly).map((e) => e.name);
    expect(n.filter((x, i) => n.indexOf(x) !== i)).toEqual([]);
  });
});
