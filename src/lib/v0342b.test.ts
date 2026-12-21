/** 0.34.2: decodificações de duas janelas (A03) e janela que fechou (A10). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
Object.assign(globalThis, { document: { hasFocus: () => true } });
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => undefined }));
import { app } from './app.svelte';
import { decodes, type RawDecode } from './decodes.svelte';
import { rig, type WsjtxStatus } from './rig.svelte';

const ws = (x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id: 'WSJT-X', dialHz: 21_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
const dec = (id: string, message = 'CQ K1ABC FN42'): RawDecode => ({ id, isNew: false, timeMs: 0, snr: -5, dt: 0.1, df: 1500, mode: '~', message, lowConfidence: false, offAir: false });

beforeEach(() => {
  rig.wsjtxGone('WSJT-X');
  rig.wsjtxGone('JTDX');
  rig.live = { connected: false, freqHz: 0, mode: '', error: null };
  app.draft.band = '40m';
  decodes.clear();
});

describe('0.34.2: cada janela com a sua banda', () => {
  it('cada janela usa a frequência dela', () => {
    rig.wsjtxStatus(ws());
    rig.wsjtxStatus(ws({ id: 'JTDX', dialHz: 7_074_000 }));
    expect(decodes.classify(dec('WSJT-X')).band).toBe('15m');
    expect(decodes.classify(dec('JTDX')).band).toBe('40m');
  });

  it('janela sem status, com outra aberta: sem banda, e não a banda da outra', () => {
    rig.wsjtxStatus(ws());
    rig.wsjtxAlive('JTDX');
    rig.live = { connected: true, freqHz: 21_074_000, mode: 'DATA-U', error: null };
    expect(decodes.classify(dec('JTDX')).band).toBe('');
  });

  it('uma janela só, ainda sem status: vale o rádio no CAT, como antes', () => {
    rig.wsjtxAlive('WSJT-X');
    rig.live = { connected: true, freqHz: 14_074_000, mode: 'USB', error: null };
    expect(decodes.classify(dec('WSJT-X')).band).toBe('20m');
  });

  it('janela fechou: as linhas dela saem e não dá para responder a elas', () => {
    rig.wsjtxStatus(ws());
    rig.wsjtxStatus(ws({ id: 'JTDX', dialHz: 7_074_000 }));
    decodes.add(dec('WSJT-X'));
    decodes.add(dec('JTDX', 'CQ K2XYZ FN31'));
    decodes.dropWindow('JTDX');
    expect(decodes.rows.map((r) => r.raw.id)).toEqual(['WSJT-X']);
  });
});
