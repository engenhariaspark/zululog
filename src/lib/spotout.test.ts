import { describe, expect, it } from 'vitest';
import { spotCommand } from './spotout';

describe('mandar spot', () => {
  it('monta o comando', () => {
    expect(spotCommand(14.025, 'ea4xyz', 'CW 599 tnx')).toBe('DX 14025.0 EA4XYZ CW 599 tnx');
    expect(spotCommand(7.07415, 'PY2XX/P', '')).toBe('DX 7074.2 PY2XX/P');
    expect(spotCommand(14.074, 'K1ABC', 'FT8 sinal ótimo em Bacabal, obrigado pelo QSO')).toBe('DX 14074.0 K1ABC FT8 sinal otimo em Bacabal, ob');
  });
  it('recusa o que está faltando', () => {
    expect(spotCommand(0, 'K1ABC', '')).toBe('');
    expect(spotCommand(14.074, '', '')).toBe('');
    expect(spotCommand(14.074, 'ABC', '')).toBe('');
  });
});
