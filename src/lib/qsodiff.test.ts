import { describe, expect, it } from 'vitest';
import { diffQso } from './qsodiff';
import type { Qso } from './types';

const base = { id: 7, call: 'PY2AA', start: '2026-12-09T10:00:00Z', band: '20m', mode: 'FT8' } as Qso;

describe('diffQso', () => {
  it('mostra só o que mudou, sem o id', () => {
    const d = diffQso(base, { ...base, id: 8, call: 'PY2AB', name: 'Ana' } as Qso);
    expect(d).toEqual([
      { field: 'call', before: 'PY2AA', after: 'PY2AB' },
      { field: 'name', before: '—', after: 'Ana' },
    ]);
  });
  it('vazio e ausente são iguais', () => {
    expect(diffQso({ ...base, comment: '' } as Qso, base)).toEqual([]);
  });
});
