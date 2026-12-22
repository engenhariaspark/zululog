/** 0.36.1: correções da auditoria da 0.36.0 (A01, A07, A09, A10, A11, S01, S08). As do rádio (S02, S03, S04) estão no rig.rs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const h = vi.hoisted(() => ({ calls: [] as [string, any][], fail: {} as Record<string, string>, opened: 0 }));
vi.mock('./native', () => ({
  invoke: async (c: string, a: any) => {
    h.calls.push([c, a]);
    if (h.fail[c]) throw h.fail[c];
  },
  listen: async () => () => {},
}));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true, closeLogFile: async () => {}, openStore: async () => (h.opened++, { kind: 'sqlite', skipped: [], all: async () => [] }) }));

import { alerts } from './alerts.svelte';
import { app } from './app.svelte';
import { cluster } from './net.svelte';
import { prefs } from './prefs.svelte';
import { rig } from './rig.svelte';
import { emptyStation } from './settings';
import { voice } from './voice.svelte';

const inner = app as any;
let n = 0;
beforeEach(() => {
  h.calls = [];
  h.fail = {};
  h.opened = 0;
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined };
  app.dbOpen = true;
  app.log = [];
  app.parked = [];
  app.clearDraft();
  app.setCall('');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('A10 e A11: o PTT solta a linha que apertou', () => {
  const sent = () => h.calls.filter((c) => c[0] === 'rig_ptt').map(([, a]) => `${a.line} ${a.on ? 'ON' : 'OFF'}`);
  it('voz: trocar para VOX no meio', async () => {
    const v = voice as any;
    v.cfg.ptt = 'cat';
    await v.ptt(true);
    v.cfg.ptt = 'vox';
    await v.halt();
    await v.ptt(false);
    expect(sent()).toEqual(['cat ON', 'cat OFF']);
  });
  it('voz: sem nada apertado, parar não corta o WSJT-X', async () => {
    (voice as any).cfg.ptt = 'cat';
    await voice.stop();
    expect(sent()).toEqual([]);
  });
  it('tecla: DTR vira RTS com ela presa; e soltar logo depois de apertar sai na ordem', async () => {
    rig.live = { ...rig.live, connected: true } as any;
    voice.cfg.ptt = 'dtr';
    const on = prefs.ptt(true);
    voice.cfg.ptt = 'rts';
    await Promise.all([on, prefs.ptt(false)]);
    expect(sent()).toEqual(['dtr ON', 'dtr OFF']);
  });
  it('tecla: o rádio recusou apertar', async () => {
    h.fail.rig_ptt = 'recusado';
    voice.cfg.ptt = 'dtr';
    await prefs.ptt(true);
    expect(prefs.tx).toBe(false);
    expect(sent()).toEqual(['dtr ON', 'dtr OFF']);
  });
});

describe('A01: o comentário novo passa pelas regras', () => {
  const rule = (id: string, x = {}) => ({ id, name: id, enabled: true, calls: '', levels: ['ANY'], bands: [], groups: [], sound: false, telegram: false, ...x }) as any;
  const spot = (comment: string, at: number) => cluster.takeSpot({ call: 'W1AW', band: '20m', mode: 'CW', freqKhz: 14025, spotter: 'X', comment, at, source: 'main' } as any);
  it('avisa uma vez por regra, e não repete enquanto a estação está no ar', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('document', { hasFocus: () => true });
    alerts.init();
    alerts.cfg.enabled = true;
    alerts.cfg.rules = [rule('W1', { calls: 'W1AW' }), rule('IOTA', { words: 'IOTA' })];
    const t0 = Date.parse('2026-12-22T12:00:00Z');
    const go = (c: string, s: number) => (vi.setSystemTime(t0 + s * 1000), spot(c, t0 + s * 1000));
    go('599', 0);
    go('IOTA NA-001', 5);
    go('IOTA NA-001', 10);
    expect(alerts.hits.map((x) => x.rule)).toEqual(['IOTA', 'W1']);
    for (let i = 1; i < 60; i++) go('IOTA', i * 100);
    expect(alerts.hits).toHaveLength(2);
    // sumiu por 40 min e voltou
    go('599', 6000 + 2400);
    expect(alerts.hits).toHaveLength(3);
  });
});

describe('A07: o QSO na espera guarda a estação dele', () => {
  it('trocar de perfil não muda a estação, nem indo e voltando da espera', () => {
    app.station = { ...emptyStation, call: 'PR8EP', grid: 'GI75su' };
    app.setCall('W1AW');
    app.park('');
    expect(app.isElsewhere(app.parked[0].station)).toBe(false);
    app.station = { ...emptyStation, call: 'PR8EP/P', grid: 'GI64' };
    app.setCall('K1ABC');
    app.unpark('W1AW', '');
    expect(app.draftStation).toMatchObject({ call: 'PR8EP', grid: 'GI75su' });
    expect(app.draftElsewhere).toBe(true);
    app.unpark('K1ABC', '');
    expect(app.draftElsewhere).toBe(false);
    expect(app.parked[0].station?.call).toBe('PR8EP');
    app.unpark('W1AW', '');
    app.clearDraft();
    expect(app.draftStation).toBeNull();
  });
});

describe('A09: QSO de fora que não entra é avisado', () => {
  const f = (k: string, v: string) => `<${k}:${v.length}>${v}`;
  const rec = (x: string) => f('CALL', 'W1AW') + f('TIME_ON', '120000') + f('MODE', 'FT8') + x + '<EOR>';
  const raw = { dxCall: 'W1AW', timeOn: '2026-12-22T12:00:00Z', mode: 'FT8', txFreqHz: 0 };
  it('ADIF sem data ou fora das bandas', async () => {
    const s = vi.spyOn(app, 'notify').mockClear();
    await inner.logFromWsjtx(rec(f('BAND', '20m')), null);
    await inner.logFromWsjtx(rec(f('QSO_DATE', '20261222') + f('FREQ', '27.5')), null);
    expect(s.mock.calls.map((c) => c[0])).toEqual([expect.stringMatching(/W1AW chegou sem a data/), expect.stringMatching(/W1AW chegou sem a banda/)]);
    expect(app.log).toEqual([]);
  });
  it('a primeira mensagem sem banda só avisa se o ADIF não completar', async () => {
    vi.useFakeTimers();
    const s = vi.spyOn(app, 'notify').mockClear();
    const lost = () => s.mock.calls.filter((c) => /chegou sem/.test(c[0])).length;
    await inner.logFromWsjtx(null, raw);
    await inner.logFromWsjtx(rec(f('QSO_DATE', '20261222') + f('BAND', '20m')), null);
    vi.advanceTimersByTime(6000);
    expect([app.log.length, lost()]).toEqual([1, 0]);
    app.log = [];
    await inner.logFromWsjtx(null, raw);
    expect(lost()).toBe(0);
    vi.advanceTimersByTime(6000);
    expect(lost()).toBe(1);
  });
});

describe('S01: gravação demorada não apaga o próximo QSO', () => {
  const q = (call: string): Qso => ({ call, start: '2026-12-22T12:00:00Z', band: '20m', mode: 'CW', extra: {} });
  const slow = () => {
    let end!: (e?: Error) => void;
    inner.store.add = (x: Qso) => new Promise((ok, no) => (end = (e) => (e ? no(e) : ok({ ...x, id: ++n }))));
    return (e?: Error) => end(e);
  };
  it('o que foi digitado durante a gravação fica', async () => {
    const end = slow();
    app.setCall('W1AW');
    const p = app.saveDraft(q('W1AW'), '', () => {});
    expect(app.draft.call).toBe('');
    app.setCall('PY2ABC');
    await Promise.resolve();
    end();
    expect(await p).toBeUndefined();
    expect(app.draft.call).toBe('PY2ABC');
    expect(app.log.map((x) => x.call)).toEqual(['W1AW']);
  });
  it('se falhar, volta para a entrada; ocupada, vai para a espera', async () => {
    let end = slow();
    app.setCall('W1AW');
    app.draft.comment = 'boa';
    let p = app.saveDraft(q('W1AW'), 'T', () => {});
    await Promise.resolve();
    end(new Error('disco'));
    expect((await p)?.back).toBe('entrada');
    expect(app.draft).toMatchObject({ call: 'W1AW', comment: 'boa' });
    end = slow();
    p = app.saveDraft(q('W1AW'), 'T', () => {});
    app.setCall('PY2ABC');
    await Promise.resolve();
    end(new Error('disco'));
    expect((await p)?.back).toBe('espera');
    expect(app.draft.call).toBe('PY2ABC');
    expect(app.parked.map((x) => [x.draft.call, x.draft.comment, x.startedAt])).toEqual([['W1AW', 'boa', 'T']]);
  });
});

describe('S08: volta de backup que não deu nem para desfazer', () => {
  it('não abre um log vazio no lugar, e termina ao abrir de novo', async () => {
    h.fail.backup_restore = 'LOG-FORA-DO-LUGAR:zululog-antes-de-voltar-x.db|em uso';
    const s = vi.spyOn(app, 'notify').mockClear();
    await app.restoreBackup('b.db');
    expect([h.opened, app.dbOpen]).toEqual([0, false]);
    expect(s.mock.calls[0][0]).toContain('zululog-antes-de-voltar-x.db');
    // ainda preso: o log não abre
    h.fail.backup_put_back = 'em uso';
    await expect(inner.unstick()).rejects.toThrow('zululog-antes-de-voltar-x.db');
    h.fail = {};
    h.calls = [];
    await inner.unstick();
    await inner.unstick();
    expect(h.calls).toEqual([['backup_put_back', { path: null, old: 'zululog-antes-de-voltar-x.db' }]]);
  });
});
