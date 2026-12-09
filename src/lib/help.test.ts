import { describe, expect, it } from 'vitest';
import { HELP, searchHelp } from './help';

describe('ajuda', () => {
  it('ids únicos e todo assunto com texto', () => {
    expect(new Set(HELP.map((h) => h.id)).size).toBe(HELP.length);
    for (const h of HELP) expect(h.body.length).toBeGreaterThan(40);
  });
  it('busca sem acento e sem maiúscula', () => {
    expect(searchHelp('radio').some((h) => h.id === 'radio')).toBe(true);
    expect(searchHelp('ETIQUETA').some((h) => h.id === 'papel')).toBe(true);
    expect(searchHelp('xyzqwe')).toEqual([]);
    expect(searchHelp('')).toHaveLength(HELP.length);
  });
});
