import { describe, expect, it, vi, beforeEach } from 'vitest';
import { combineRules, commentMatches, ruleMatches, type AlertRule } from './clusteralert';
import { emptyDraft, MAX_PARKED, parkIn, type Parked } from './qsoentry';

const rule = (x: Partial<AlertRule>): AlertRule => ({ id: 'x', name: 'IOTA', enabled: true, calls: '', levels: ['ANY'], bands: [], groups: [], sound: true, telegram: false, ...x });
const spot = (comment: string) => ({ call: 'PY1ABC', band: '20m', mode: 'CW', comment });

describe('alerta pelo comentário do spot', () => {
  it('palavra inteira, sem maiúscula nem acento', () => {
    expect(commentMatches('IOTA', 'iota SA-028')).toBe(true);
    expect(commentMatches('SOTA', 'QTH Minnesota')).toBe(false);
    expect(commentMatches('sota, pota', 'POTA:BR-0001')).toBe(true);
    expect(commentMatches('expedição', 'EXPEDICAO ilha')).toBe(true);
    expect(commentMatches('5 W', 'QRP 5  w tnx')).toBe(true);
  });
  it('curingas e sinais não viram expressão regular', () => {
    expect(commentMatches('SA-*', 'IOTA SA-028')).toBe(true);
    expect(commentMatches('SA-*', 'USA-028')).toBe(false);
    expect(commentMatches('SA-0?8', 'SA-028')).toBe(true);
    expect(commentMatches('a.b', 'AXB')).toBe(false);
    expect(commentMatches('(up', 'QSX (UP 5)')).toBe(true);
    expect(() => commentMatches('[(\\+$', 'x')).not.toThrow();
  });
  it('vazio vale para qualquer um; só curinga não é filtro', () => {
    for (const w of [undefined, '', ' , ;', '*']) expect(commentMatches(w, '')).toBe(true);
    expect(commentMatches('IOTA', undefined)).toBe(false);
  });
  it('soma com as outras condições da regra, e regra antiga (sem o campo) segue igual', () => {
    expect(ruleMatches(rule({ words: 'IOTA' }), spot('IOTA SA-028'), 'WORKED')).toBe(true);
    expect(ruleMatches(rule({ words: 'IOTA' }), spot('599'), 'WORKED')).toBe(false);
    expect(ruleMatches(rule({ words: 'IOTA', bands: ['40m'] }), spot('IOTA'), 'WORKED')).toBe(false);
    expect(ruleMatches(rule({}), spot('nada'), 'WORKED')).toBe(true);
    expect(combineRules([rule({ words: 'POTA', name: 'P' }), rule({ words: 'IOTA' })], spot('IOTA'), undefined)?.name).toBe('IOTA');
  });
});

const parked = (call: string, startedAt = ''): Parked => ({ draft: { ...emptyDraft(), call }, startedAt, auto: {} });

describe('QSO na espera', () => {
  it('o mesmo indicativo troca o que estava, e cheia não perde nenhum', () => {
    let l: Parked[] = [];
    for (let i = 0; i < MAX_PARKED; i++) l = parkIn(l, parked(`PY${i}AA`))!;
    expect(parkIn(l, parked('W1AW'))).toBeUndefined();
    const again = parkIn(l, parked('PY0AA', '2026-12-22T10:00:00Z'))!;
    expect(again).toHaveLength(MAX_PARKED);
    expect(again.at(-1)!.startedAt).toBe('2026-12-22T10:00:00Z');
  });
});

describe('na tela', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) });
    vi.resetModules();
  });
  it('guardar, atender outro e voltar: nada se mistura', async () => {
    const { app } = await import('./app.svelte');
    app.setCall('PY1AAA');
    app.fillAuto('PY1AAA', { name: 'Ana' });
    Object.assign(app.draft, { band: '40m', comment: 'boa', rstRcvd: '57' });
    expect(app.park('2026-12-22T10:00:00.000Z')).toBe(true);
    expect(app.draft.call + app.draft.name + app.draft.comment).toBe('');
    app.setCall('W1AW');
    app.draft.comment = 'dx';
    expect(app.unpark('PY1AAA', '2026-12-22T10:05:00.000Z')).toBe('2026-12-22T10:00:00.000Z');
    expect(app.draft).toMatchObject({ call: 'PY1AAA', name: 'Ana', band: '40m', comment: 'boa', rstRcvd: '57' });
    // o outro foi para o lugar dele, com a hora dele
    expect(app.parked.map((p) => [p.draft.call, p.draft.comment, p.startedAt])).toEqual([['W1AW', 'dx', '2026-12-22T10:05:00.000Z']]);
    // o nome veio sozinho para a Ana: trocar o indicativo tira
    app.setCall('PY1AAB');
    expect(app.draft.name).toBe('');
    app.dropParked('W1AW');
    expect(app.parked).toEqual([]);
    expect(app.unpark('W1AW', '')).toBeUndefined();
  });
  it('porta do rádio compartilhado e quando a porta COM não pode ser solta', async () => {
    const { rig, newProfile, PRESETS, sharePortOf } = await import('./rig.svelte');
    expect(sharePortOf({})).toBe(4532);
    expect(sharePortOf({ sharePort: 80 })).toBe(4532);
    expect(sharePortOf({ sharePort: 4600 })).toBe(4600);
    const p = newProfile(PRESETS.find((x) => x.label.includes('FT-710'))!);
    rig.rigs = { profiles: [{ ...p, share: true }], active: p.id };
    expect(rig.shared).toBe(true);
    await rig.releasePort();
    expect(rig.standby).toBe('none');
    rig.rigs = { profiles: [{ ...p, share: true, kind: 'rigctld' }], active: p.id };
    expect(rig.shared).toBe(false);
  });
});
