import { describe, expect, it } from 'vitest';
import { clearAuto, fillEmpty } from './autofill';

const draft = () => ({ name: '', qth: '', grid: '' });

describe('preenchimento automático', () => {
  it('preenche só o vazio e guarda o que pôs', () => {
    const d = { ...draft(), name: 'Zé' };
    const a = fillEmpty(d, { name: 'José', qth: 'Bacabal', grid: 'GI85' }, {});
    expect(d).toEqual({ name: 'Zé', qth: 'Bacabal', grid: 'GI85' });
    expect(a).toEqual({ qth: 'Bacabal', grid: 'GI85' });
  });

  it('troca de indicativo tira o grid antigo (causa do 0 km / 0°)', () => {
    const d = draft();
    const a = fillEmpty(d, { name: 'Edimilson', grid: 'GI85' }, {});
    clearAuto(d, a);
    expect(d).toEqual(draft());
  });

  it('o que o operador digitou fica', () => {
    const d = draft();
    const a = fillEmpty(d, { qth: 'Bacabal', grid: 'GI85' }, {});
    d.grid = 'FN31';
    clearAuto(d, a);
    expect(d).toEqual({ name: '', qth: '', grid: 'FN31' });
  });
});
