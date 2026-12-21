/** 0.34.3: os achados de maior impacto da auditoria fina da 0.34.2 (A02, A03, A08, A09, A13, A15, A16, A17, A18). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';

const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { listeners: new Map<string, (e: { payload: unknown }) => void>() };
});
vi.mock('./store', async (original) => ({ ...(await original<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => undefined }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, fn: (e: { payload: unknown }) => void) => {
    h.listeners.set(name, fn);
    return () => undefined;
  },
}));

import { app } from './app.svelte';
import { rig, type WsjtxStatus } from './rig.svelte';
import { decodes, type RawDecode } from './decodes.svelte';
import { clublogFileOutcome, type ClublogUpload } from './online';

type Inner = { store: unknown; logFromWsjtx(a: string | null, r: Record<string, unknown> | null): Promise<void> };
const inner = app as unknown as Inner;
const raw = (x: Record<string, unknown> = {}) => ({ dxCall: 'K1ABC', timeOn: '2026-12-18T12:00:00Z', txFreqHz: 14_074_000, mode: 'FT8', myCall: 'PR8EP', ...x });
const adif = (pwr: string, extra = '<MODE:3>FT8') =>
  `<CALL:5>K1ABC<QSO_DATE:8>20261218<TIME_ON:6>120000<BAND:3>20m${extra}<FREQ:9>14.074000<TX_PWR:${pwr.length}>${pwr}<EOR>`;
const ws = (id: string, x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id, dialHz: 14_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
const dec = (id: string, message = 'CQ W1AW FN31'): RawDecode => ({ id, isNew: true, timeMs: 0, snr: 0, dt: 0, df: 1000, mode: '~', message, lowConfidence: false, offAir: false });

let updates: Qso[];
let failNext: boolean;
beforeEach(() => {
  rig.wsjtxGone('A');
  rig.wsjtxGone('B');
  rig.live = { connected: false, freqHz: 0, mode: '', error: null };
  app.log = [];
  app.station = { ...app.station, call: 'PR8EP', txPwr: 100, grid: 'GI75SU' };
  app.qsoAddedHooks.length = 0;
  updates = [];
  failNext = false;
  let id = 0;
  inner.store = {
    add: async (q: Qso) => ({ ...q, id: ++id }),
    update: async (q: Qso) => {
      if (failNext) {
        failNext = false;
        throw new Error('disk busy');
      }
      updates.push(q);
    },
  };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('complemento do WSJT-X (A02, A03)', () => {
  it('A02: potência corrigida à mão não é trocada pelo ADIF que chega depois', async () => {
    await inner.logFromWsjtx(null, raw());
    expect(app.log[0].txPwr).toBe(100); // a da estação
    await app.updateQso({ ...app.log[0], txPwr: 50 });
    await inner.logFromWsjtx(adif('5'), null);
    expect(app.log).toHaveLength(1);
    expect(app.log[0].txPwr).toBe(50);
  });

  it('A02: sem mexer à mão, o ADIF continua corrigindo a potência padrão (comportamento da 0.34.2)', async () => {
    await inner.logFromWsjtx(null, raw());
    await inner.logFromWsjtx(adif('5'), null);
    expect(app.log[0].txPwr).toBe(5);
  });

  it('A03: se o banco recusar o complemento, o mesmo ADIF reenviado ainda completa', async () => {
    await inner.logFromWsjtx(null, raw());
    failNext = true;
    await inner.logFromWsjtx(adif('5'), null).catch(() => undefined);
    expect(app.log[0].txPwr).toBe(100);
    await inner.logFromWsjtx(adif('5'), null);
    expect(app.log[0].txPwr).toBe(5);
  });
});

describe('QSO sem modo (A13, A16)', () => {
  it('A13: pacote UDP sem modo não vira FT8 nem é gravado', async () => {
    const say = vi.spyOn(app, 'notify');
    await inner.logFromWsjtx(null, raw({ mode: '' }));
    expect(app.log).toHaveLength(0);
    expect(say).toHaveBeenCalledWith(expect.stringContaining('K1ABC'), 'erro');
  });

  it('A16: ADIF sem MODE não entra no log com modo vazio', async () => {
    await inner.logFromWsjtx(adif('5', ''), null);
    expect(app.log).toHaveLength(0);
  });
});

describe('ganchos depois de gravar (A15)', () => {
  it('integração que falha não faz a gravação parecer que falhou', async () => {
    const say = vi.spyOn(app, 'notify');
    const seen: string[] = [];
    app.qsoAddedHooks.push(() => {
      throw new Error('repasse caiu');
    });
    app.qsoAddedHooks.push((q) => void seen.push(q.call));
    await expect(app.addQso({ call: 'K1ABC', start: '2026-12-18T12:00:00Z', band: '20m', mode: 'SSB', extra: {} })).resolves.toBeUndefined();
    expect(app.log).toHaveLength(1);
    expect(seen).toEqual(['K1ABC']); // o gancho seguinte ainda roda
    expect(say).toHaveBeenCalledWith(expect.stringContaining('repasse caiu'), 'erro');
  });

  it('rejeição assíncrona de um gancho também vira aviso', async () => {
    const say = vi.spyOn(app, 'notify');
    app.qsoAddedHooks.push((() => Promise.reject(new Error('sem rede'))) as unknown as (q: Qso) => void);
    await app.addQso({ call: 'K2XYZ', start: '2026-12-18T12:00:00Z', band: '20m', mode: 'CW', extra: {} });
    await new Promise((r) => setTimeout(r, 0));
    expect(say).toHaveBeenCalledWith(expect.stringContaining('sem rede'), 'erro');
  });
});

describe('várias janelas do WSJT-X/JTDX (A08, A09, A17)', () => {
  it('A08: janela muda há mais de 40 s não conta como ativa; se voltar, o status volta', () => {
    vi.useFakeTimers();
    rig.wsjtxStatus(ws('A'));
    vi.advanceTimersByTime(41_000);
    rig.wsjtxGone();
    expect(rig.wsjtxOf('A')).toBeNull();
    expect(rig.otherWsjtx('B')).toBe(false);
    rig.wsjtxAlive('A');
    expect(rig.wsjtxOf('A')?.dialHz).toBe(14_074_000);
  });

  it('A09: janela com frequência zero não herda a banda da outra', () => {
    rig.wsjtxStatus(ws('A'));
    rig.wsjtxStatus(ws('B', { dialHz: 0 }));
    rig.live = { connected: true, freqHz: 14_074_000, mode: 'DATA-U', error: null };
    expect(decodes.classify(dec('B')).band).toBe('');
    expect(decodes.classify(dec('A')).band).toBe('20m');
  });

  it('A09: com uma janela só, sem frequência, o CAT ainda serve', () => {
    rig.wsjtxStatus(ws('A', { dialHz: 0 }));
    rig.live = { connected: true, freqHz: 7_074_000, mode: 'DATA-U', error: null };
    expect(decodes.classify(dec('A')).band).toBe('40m');
  });

  it('A17: limpar a janela A deixa as linhas da janela B', async () => {
    await decodes.init();
    decodes.rows = [decodes.classify(dec('A', 'CQ K1ABC FN42')), decodes.classify(dec('B'))];
    h.listeners.get('wsjtx-clear')!({ payload: 'A' });
    expect(decodes.rows.map((r) => r.raw.id)).toEqual(['B']);
    h.listeners.get('wsjtx-clear')!({ payload: '' });
    expect(decodes.rows).toEqual([]);
  });
});

describe('Club Log (A18)', () => {
  const st = (accepted: number, duplicates: number, faults: number): ClublogUpload => ({ id: '1', status: 'finished', finished: true, accepted, duplicates, faults });
  it('contagem maior do que a enviada fica para conferir', () => {
    expect(clublogFileOutcome(st(4, 0, 0), 3)).toBe('check');
    expect(clublogFileOutcome(st(2, 1, 0), 3)).toBe('all');
  });
});
