import bundled from '../data/cty.csv?raw';
import { describe, expect, it } from 'vitest';
import { CtyDb } from './dxcc';

// A base que vai dentro do programa precisa estar inteira e certa.
describe('base de países embutida (Big CTY)', () => {
  const db = CtyDb.parse(bundled);
  it('tem todas as entidades', () => {
    expect(db.size).toBeGreaterThanOrEqual(340);
  });
  it('acerta indicativos conhecidos', () => {
    const pr8 = db.lookup('PR8EP')!;
    expect(pr8.dxcc).toBe(108);
    expect(pr8.ituz).toBe(13);
    expect(db.lookup('KH6/PR8EP')?.dxcc).toBe(110);
    expect(db.lookup('PY0FF')?.dxcc).toBe(56);
    expect(db.lookup('KL7AA')?.dxcc).toBe(6);
    expect(db.lookup('4U1UN')?.dxcc).toBe(289);
  });
});
