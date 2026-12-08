import { describe, expect, it } from 'vitest';
import { emptyStation } from './settings';
import { addressLines, fillFromCall, stationExtra } from './station';

const st = { ...emptyStation, call: 'PR8EP', name: 'Edimilson', qth: 'Bacabal', grid: 'GI85ra', street: 'Rua A, 10', state: 'ma', zip: '65700-000', country: 'Brazil', dxcc: '108', cqz: '11', ituz: '13', iota: '', rig: 'FT-710', antenna: 'Dipolo' };

describe('estação', () => {
  it('vira campos MY_ do ADIF', () => {
    const x = stationExtra(st);
    expect(x).toMatchObject({ MY_NAME: 'Edimilson', MY_STREET: 'Rua A, 10', MY_CITY: 'Bacabal', MY_STATE: 'MA', MY_POSTAL_CODE: '65700-000', MY_COUNTRY: 'Brazil', MY_DXCC: '108', MY_CQ_ZONE: '11', MY_ITU_ZONE: '13', MY_RIG: 'FT-710', MY_ANTENNA: 'Dipolo' });
    expect(x.MY_IOTA).toBeUndefined();
    expect(stationExtra({ ...st, cqz: 'onze' }).MY_CQ_ZONE).toBeUndefined();
  });
  it('preenche país e zonas pelo indicativo sem apagar o digitado', () => {
    const info = { call: 'PR8EP', name: 'Brazil', dxcc: 108, prefix: 'PY', cont: 'SA', cqz: 11, ituz: 13, lat: 0, lon: 0, tz: -3 };
    const f = fillFromCall({ ...emptyStation, cqz: '12' }, info);
    expect(f).toMatchObject({ country: 'Brazil', dxcc: '108', cqz: '12', ituz: '13', cont: 'SA' });
    expect(fillFromCall({ ...emptyStation, cqz: '12' }, info, true).cqz).toBe('11');
  });
  it('linhas de endereço', () => {
    expect(addressLines(st)).toEqual(['Rua A, 10', '65700-000  Bacabal - ma', 'Brazil']);
  });
});
