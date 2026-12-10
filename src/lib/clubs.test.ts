import { describe, expect, it } from 'vitest';
import { baseCall, clubExtra, memberships, parseRoster, type Club } from './clubs';

describe('clubes', () => {
  it('indicativo-base', () => {
    expect(baseCall('PY2XX/P')).toBe('PY2XX');
    expect(baseCall('CT/PY2XX')).toBe('PY2XX');
    expect(baseCall('pr8ep')).toBe('PR8EP');
  });

  it('lê listas de sócios de vários jeitos', () => {
    const skcc = 'NR CALL NAME CITY SPC\n1 W1AW HQ Newington CT\n12345T K1ABC John Boston MA\n23456 PY2XX/P Ze SP\n';
    const m = parseRoster(skcc);
    expect(m.get('K1ABC')).toBe('12345T');
    expect(m.get('PY2XX')).toBe('23456');
    expect(m.get('W1AW')).toBe('1');
    expect(m.has('NAME')).toBe(false);
    const csv = 'Call;Number;Name\nPR8EP;3021;Edimilson\n"EA4XYZ";"99";"Ana"\n';
    const c = parseRoster(csv);
    expect(c.get('PR8EP')).toBe('3021');
    expect(c.get('EA4XYZ')).toBe('99');
    expect(parseRoster('PY8AA\nPY8BB\n').size).toBe(2);
  });

  it('marca o sócio e o campo ADIF', () => {
    const clubs: Club[] = [
      { id: 'a', name: 'SKCC', adif: 'SKCC', enabled: true, count: 1, loaded: '' },
      { id: 'b', name: 'LABRE', adif: '', enabled: true, count: 1, loaded: '' },
      { id: 'c', name: 'Off', adif: 'FISTS', enabled: false, count: 1, loaded: '' },
    ];
    const rosters = new Map([
      ['a', new Map([['K1ABC', '12345T']])],
      ['b', new Map([['K1ABC', '']])],
      ['c', new Map([['K1ABC', '9']])],
    ]);
    const m = memberships('K1ABC/M', clubs, rosters);
    expect(m.map((x) => x.club.name)).toEqual(['SKCC', 'LABRE']);
    expect(clubExtra(m)).toEqual({ SKCC: '12345T' });
    expect(memberships('PY2XX', clubs, rosters)).toEqual([]);
  });
});
