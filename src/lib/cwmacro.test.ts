import { describe, expect, it } from 'vitest';
import { DEFAULT_MEMORIES, cutNumbers, expandCw } from './cwmacro';

const c = { myCall: 'PR8EP', myName: 'Edimilson Lucena', myQth: 'Bacabal', myGrid: 'GI75os', call: 'PY2AA', name: 'joão', rst: '599' };

describe('macros do CW', () => {
  it('troca as macros', () => {
    expect(expandCw(DEFAULT_MEMORIES[0].text, c).text).toBe('CQ CQ DE PR8EP PR8EP K');
    expect(expandCw('{CALL} UR {RST} NAME {MYNAME} {NAME} {MYGRID}', c).text).toBe('PY2AA UR 599 NAME EDIMILSON JOAO GI75');
    expect(expandCw('{CALL} {RST} {NR}', { ...c, nr: 7 }, true).text).toBe('PY2AA 5NN TT7');
  });
  it('{LOG} pede para gravar', () => {
    const r = expandCw(DEFAULT_MEMORIES[2].text, c);
    expect(r.log).toBe(true);
    expect(r.text).toBe('PY2AA TNX QSO 73 DE PR8EP <SK>');
    expect(expandCw('{XYZ}', c).text).toBe('{XYZ}');
  });
  it('números cortados', () => {
    expect(cutNumbers('599')).toBe('5NN');
    expect(cutNumbers('100')).toBe('1TT');
  });
});
