/** 0.37.0: alerta da referência que falta (IOTA, POTA, SOTA, WWFF) e países/continentes escondidos no FT8. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  // regras guardadas pela 0.36.2: sem a de referência
  m.set('zululog.alertas', JSON.stringify({ enabled: true, rules: [{ id: 'novo-pais', name: 'País novo', std: true, enabled: true, calls: '', levels: ['NEW_ONE'], bands: [], groups: [], sound: true, telegram: true }] }));
});
import { alerts } from './alerts.svelte';
import { app } from './app.svelte';
import { DEFAULT_RULES, ruleMatches, withRefRule, type AlertRule } from './clusteralert';
import { decodes, type RawDecode } from './decodes.svelte';
import { hiddenPlace } from './ft8';
import { refIndex, refsExtra, refsNeeded, spotRefs, typedRefs } from './spotrefs';
import type { SpotItem } from './spots';

const inner = app as any;
const qso = (extra: Record<string, string>, p: Partial<Qso> = {}): Qso => ({ id: 1, call: 'PS8AA', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'SSB', extra, ...p });
const spot = (comment: string, p: Partial<SpotItem> = {}): SpotItem => ({ spotter: 'PY2AA', freqKhz: 14260, call: 'PR8ZX', comment, time: '1200', at: Date.now(), band: '20m', mode: 'SSB', ...p });
const keys = (c: string, known?: (r: { prog: string; key: string }) => boolean | undefined) => spotRefs(c, known as never).map((r) => `${r.prog} ${r.key}`);

describe('referências no comentário', () => {
  it('acha as quatro, escritas de vários jeitos', () => {
    expect(keys('IOTA SA-016 up 5')).toEqual(['IOTA SA-016']);
    expect(keys('tnx sa-016!')).toEqual(['IOTA SA-016']);
    expect(keys('IOTA SA 016')).toEqual(['IOTA SA-016']);
    expect(keys('IOTA/SA016 qsx 14265')).toEqual(['IOTA SA-016']);
    expect(keys('POTA K-1234 CW')).toEqual(['POTA US-1234']);
    expect(keys('US-1234@US-ME, US-0002')).toEqual(['POTA US-1234', 'POTA US-0002']);
    expect(keys('SOTA PP1/ES-001')).toEqual(['SOTA PP1/ES-001']);
    expect(keys('[SOTA] PY1/RJ-001')).toEqual(['SOTA PY1/RJ-001']);
    expect(keys('WWFF:PYFF-0012 / BR-0034')).toEqual(['WWFF PYFF-0012', 'POTA BR-0034']);
  });
  it('não inventa', () => {
    for (const c of ['', 'FT8 -12 dB', 'EU 599', 'NA 001 tu', 'QSL-2026', 'tnx 73', 'W7W/KG-1', 'UP 5-10', '14260', 'SA-0166X', 'VK9/OC-267']) expect(keys(c), c).toEqual(c === 'VK9/OC-267' ? ['SOTA VK9/OC-267'] : []);
  });
  it('com a lista oficial, o que não existe só vale com a palavra ao lado', () => {
    const none = () => false;
    expect(keys('DE-2026 fest', none)).toEqual([]);
    expect(keys('POTA DE-2026', none)).toEqual(['POTA DE-2026']);
    expect(keys('ABC-1234', () => true)).toEqual(['POTA ABC-1234']);
  });
});

it('campo da entrada: lê, separa por programa e recusa o que não é referência', () => {
  expect(refsExtra('sa-016, k-0001 US-0002; PY1/RJ-001 PYFF-0012')).toEqual({ IOTA: 'SA-016', POTA_REF: 'US-0001,US-0002', SOTA_REF: 'PY1/RJ-001', WWFF_REF: 'PYFF-0012' });
  expect(refsExtra('')).toEqual({});
  expect(typedRefs('SA-016, SA16').bad).toEqual(['SA16']);
});

it('o que falta: nova, trabalhada sem confirmar e garantida', () => {
  const idx = refIndex([qso({ IOTA: 'SA-016' }), qso({ IOTA: 'SA-041' }, { lotwRcvd: 'Y' }), qso({ POTA_REF: 'K-0001' }), qso({ SIG: 'POTA', SIG_INFO: 'BR-0034' }), qso({})]);
  const need = (c: string) => refsNeeded(spotRefs(c), idx).map((n) => `${n.key} ${n.need}`);
  expect(need('SA-016')).toEqual(['SA-016 unconf']);
  expect(need('SA-041')).toEqual([]);
  expect(need('US-0001 BR-0034 BR-0035')).toEqual(['BR-0035 new']);
});

describe('regra', () => {
  const rule = (p: Partial<AlertRule>): AlertRule => ({ ...DEFAULT_RULES.find((r) => r.id === 'referencia')!, enabled: true, ...p });
  const s = (need: 'new' | 'unconf', prog: 'IOTA' | 'POTA' = 'IOTA') => ({ call: 'PR8ZX', band: '20m', mode: 'SSB', needs: [{ prog, key: 'SA-016', need }] });
  it('pede referência que falta, do programa escolhido', () => {
    expect(ruleMatches(rule({}), s('new'), 'CONFIRMED')).toBe(true);
    expect(ruleMatches(rule({}), s('unconf'), 'CONFIRMED')).toBe(false);
    expect(ruleMatches(rule({ refUnconf: true }), s('unconf'), 'CONFIRMED')).toBe(true);
    expect(ruleMatches(rule({}), s('new', 'POTA'), 'NEW_ONE')).toBe(false);
    expect(ruleMatches(rule({}), { call: 'PR8ZX', band: '20m', mode: 'SSB' }, 'NEW_ONE')).toBe(false);
    expect(ruleMatches(rule({ refs: [] }), { call: 'PR8ZX', band: '20m', mode: 'SSB' }, 'CONFIRMED')).toBe(true);
  });
  it('quem já tinha regras recebe a nova uma vez, desligada', () => {
    expect(alerts.cfg.rules.map((r) => [r.id, r.enabled])).toEqual([['novo-pais', true], ['referencia', false]]);
    expect(alerts.cfg.refRule).toBe(true);
    expect(withRefRule(alerts.cfg.rules)).toHaveLength(2);
  });
});

describe('no programa', () => {
  let n = 0;
  beforeEach(() => {
    alerts.init();
    alerts.hits = [];
    alerts.cfg.rules = [{ ...DEFAULT_RULES.find((r) => r.id === 'referencia')!, enabled: true }];
    app.station = { ...app.station, call: 'PR8EP' };
    app.log = [];
    app.dbOpen = true;
    inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined };
    app.setCall('');
  });
  it('avisa a ilha que falta, uma vez; outra ilha da mesma estação é outro aviso; a trabalhada não toca', () => {
    alerts.check(spot('IOTA SA-016'));
    alerts.check(spot('IOTA SA-016'), true);
    alerts.check(spot('sem nada'));
    expect(alerts.hits.map((h) => h.rule)).toEqual(['Referência nova (SA-016)']);
    alerts.check(spot('IOTA SA-041'));
    expect(alerts.hits).toHaveLength(2);
    app.log = [qso({ IOTA: 'SA-024' })];
    alerts.check(spot('IOTA SA-024', { call: 'PS8AA' }));
    expect(alerts.hits).toHaveLength(2);
  });
  it('spot clicado leva a referência; trocar de indicativo limpa', () => {
    app.takeSpot(spot('POTA K-1234 e SA-016'));
    expect(app.draft.refs).toBe('US-1234, SA-016');
    app.takeSpot(spot('ouvindo bem'));
    expect(app.draft.refs).toBe('US-1234, SA-016');
    app.setCall('K1ABC');
    expect(app.draft.refs).toBe('');
  });
  it('QSO que o WSJT-X grava leva a referência do spot; o de outro programa, não', async () => {
    const adif = (h: string) => `<CALL:5>PR8ZX<QSO_DATE:8>20261223<TIME_ON:6>${h}<BAND:3>20m<MODE:3>FT8<EOR>`;
    app.takeSpot(spot('SA-016', { mode: 'FT8', freqKhz: 14074 }));
    await inner.logFromWsjtx(adif('120000'), null, 'N1MM');
    await inner.logFromWsjtx(adif('130000'), null, 'WSJT-X');
    expect(app.log.map((q) => q.extra.IOTA)).toEqual([undefined, 'SA-016']);
    expect(alerts.needsOf(spot('SA-016'))[0].need).toBe('unconf');
  });
});

describe('lugares escondidos no FT8', () => {
  const h = { hideMine: true, hideConts: ['EU'] };
  it('país novo, quem me chama e país desconhecido aparecem sempre', () => {
    expect(hiddenPlace('NEW_GRID', { dxcc: 108, cont: 'SA' }, h, 108)).toBe(true);
    expect(hiddenPlace('B4', { dxcc: 230, cont: 'EU' }, h, 108)).toBe(true);
    expect(hiddenPlace('NEW_CALL', { dxcc: 100, cont: 'SA' }, h, 108)).toBe(false);
    expect(hiddenPlace('ME', { dxcc: 108, cont: 'SA' }, h, 108)).toBe(false);
    expect(hiddenPlace('NEW_ONE', { dxcc: 230, cont: 'EU' }, h, 108)).toBe(false);
    expect(hiddenPlace('NEW_CALL', {}, h, undefined)).toBe(false);
  });
  it('a linha escondida não vira aviso', () => {
    vi.spyOn(app, 'lookup').mockImplementation((c: string) => ({ call: c, name: c.startsWith('P') ? 'Brazil' : 'Germany', dxcc: c.startsWith('P') ? 108 : 230, cont: c.startsWith('P') ? 'SA' : 'EU' }) as never);
    app.log = [qso({}, { dxcc: 230, country: 'Germany', call: 'DL1AA', band: '40m', mode: 'CW' }), qso({}, { dxcc: 108, country: 'Brazil', call: 'PY1AA', band: '40m', mode: 'CW' })];
    const raw = (message: string, timeMs: number): RawDecode => ({ id: 'WSJT-X', isNew: true, timeMs, snr: -5, dt: 0, df: 1000, mode: '~', message, lowConfidence: false, offAir: false });
    decodes.cfg.hideConts = ['EU'];
    decodes.add(raw('CQ DL2BB JO31', 15_000));
    expect([decodes.hidden(decodes.rows[0]), decodes.lastAlert]).toEqual([true, null]);
    decodes.add(raw('CQ PY2BB GG66', 30_000));
    expect(decodes.lastAlert?.msg?.call).toBe('PY2BB');
    decodes.add(raw('PR8EP DL2BB -10', 45_000));
    expect([decodes.hidden(decodes.rows[0]), decodes.lastAlert?.worth]).toEqual([false, 'ME']);
    decodes.cfg.hideConts = [];
  });
});
