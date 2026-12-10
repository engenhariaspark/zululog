import { describe, expect, it } from 'vitest';
import { AlertDedupe, DEFAULT_RULES, alertText, callMatches, ruleMatches } from './clusteralert';

const sp = { call: 'PY0FX', band: '20m', mode: 'CW', freqKhz: 14025, spotter: 'W3LPL', comment: 'up 1' };

describe('alertas do cluster', () => {
  it('indicativos com *', () => {
    expect(callMatches('PY0F*, 3Y0J', 'py0fx')).toBe(true);
    expect(callMatches('PY0F*, 3Y0J', '3Y0J')).toBe(true);
    expect(callMatches('PY0F*, 3Y0J', '3Y0JX')).toBe(false);
    expect(callMatches('', 'K1ABC')).toBe(true);
    expect(callMatches('VP8?', 'VP8A')).toBe(true);
  });
  it('regras padrão', () => {
    const [pais, bandaModo, vig] = DEFAULT_RULES;
    expect(ruleMatches(pais, sp, 'NEW_ONE')).toBe(true);
    expect(ruleMatches(pais, sp, 'NEW_BAND')).toBe(false);
    expect(ruleMatches(bandaModo, sp, 'NEW_MODE')).toBe(true);
    expect(ruleMatches(bandaModo, sp, 'WORKED')).toBe(false);
    expect(ruleMatches(vig, sp, 'WORKED')).toBe(false); // desligada por padrão
    expect(ruleMatches({ ...vig, enabled: true }, sp, 'CONFIRMED')).toBe(true);
    expect(ruleMatches({ ...vig, enabled: true }, { ...sp, call: 'K1ABC' }, 'NEW_ONE')).toBe(false);
  });
  it('banda e grupo de modo', () => {
    const r = { ...DEFAULT_RULES[0], bands: ['40m'], groups: ['CW' as const] };
    expect(ruleMatches(r, sp, 'NEW_ONE')).toBe(false);
    expect(ruleMatches(r, { ...sp, band: '40m' }, 'NEW_ONE')).toBe(true);
    expect(ruleMatches(r, { ...sp, band: '40m', mode: 'FT8' }, 'NEW_ONE')).toBe(false);
    const slot = { ...DEFAULT_RULES[0], levels: ['NEW_SLOT' as const] };
    expect(ruleMatches(slot, sp, 'NEW_BAND')).toBe(true);
  });
  it('não repete em 30 minutos', () => {
    const d = new AlertDedupe();
    expect(d.fresh(sp, 0)).toBe(true);
    expect(d.fresh({ ...sp, mode: 'CW' }, 60_000)).toBe(false);
    expect(d.fresh({ ...sp, band: '40m' }, 60_000)).toBe(true);
    expect(d.fresh(sp, 31 * 60_000)).toBe(true);
  });
  it('texto', () => {
    expect(alertText('País novo', sp, 'Fernando de Noronha')).toBe('País novo: PY0FX 14025.0 kHz 20m CW — Fernando de Noronha (de W3LPL: up 1)');
  });
});
