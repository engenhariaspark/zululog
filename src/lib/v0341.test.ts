/** 0.34.1: com o CAT fora e o WSJT-X aberto, segue a frequência dele sem disputar a porta COM. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { calls: [] as string[] };
});
vi.mock('./store', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string) => void h.calls.push(c) }));

import { newProfile, rig, type RigKind, type WsjtxStatus } from './rig.svelte';

const ws = (x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id: 'WSJT-X', dialHz: 21_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
const cat = (connected: boolean, freqHz = 0) => rig.catState({ connected, freqHz, mode: connected ? 'USB' : '', error: connected ? null : 'porta ocupada' });
const pass = async (ms: number) => {
  vi.setSystemTime(Date.now() + ms);
  await rig.checkStandby();
};

async function start(kind: RigKind) {
  const p = { ...newProfile({ label: 'Rádio', kind, baud: 38400, hint: '' }), id: 'r1', port: 'COM3' };
  rig.rigs = { profiles: [p], active: 'r1' };
  await rig.applyRig();
  h.calls.length = 0;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T12:00:00Z'));
  rig.wsjtxGone('WSJT-X');
  await start('yaesu');
});

describe('troca entre CAT e WSJT-X', () => {
  it('CAT ocupado: segue o WSJT-X, solta a porta e volta quando ele fecha', async () => {
    cat(false);
    rig.wsjtxStatus(ws());
    await pass(2000);
    expect(rig.standby).toBe('none');
    await pass(3000);
    expect(rig.standby).toBe('auto');
    expect(rig.live).toMatchObject({ connected: true, freqHz: 21_074_000 });
    expect(h.calls).toEqual(['rig_disconnect']);
    cat(false); // aviso atrasado do CAT que parou
    expect(rig.live.connected).toBe(true);
    rig.wsjtxStatus(ws({ dialHz: 14_074_000 }));
    expect(rig.live.freqHz).toBe(14_074_000);
    expect(await rig.setFreq(7_000_000)).toBeUndefined();
    rig.wsjtxGone('WSJT-X');
    await pass(5000);
    expect(rig.standby).toBe('auto');
    expect(h.calls).not.toContain('rig_connect');
    await pass(6000);
    expect(rig.standby).toBe('none');
    expect(h.calls).toContain('rig_connect');
  });

  it('WSJT-X reaberto em seguida: a porta continua dele', async () => {
    rig.wsjtxStatus(ws());
    await pass(5000);
    rig.wsjtxGone('WSJT-X');
    await pass(5000);
    rig.wsjtxStatus(ws());
    await pass(20_000);
    expect(rig.standby).toBe('auto');
    expect(h.calls).not.toContain('rig_connect');
  });

  it('CAT funcionando manda, e um tropeço curto não troca', async () => {
    cat(true, 7_100_000);
    rig.wsjtxStatus(ws());
    await pass(60_000);
    expect(rig.live.freqHz).toBe(7_100_000);
    cat(false);
    await pass(2000);
    cat(true, 7_101_000);
    await pass(3000);
    expect(rig.standby).toBe('none');
    expect(rig.live.freqHz).toBe(7_101_000);
  });

  it('sem WSJT-X, ou com ele sem frequência, não troca', async () => {
    cat(false);
    await pass(60_000);
    expect(rig.standby).toBe('none');
    rig.wsjtxStatus(ws({ dialHz: 0 }));
    await pass(1000);
    expect(rig.standby).toBe('none');
  });

  it('soltar a porta à mão espera o WSJT-X abrir', async () => {
    cat(true, 7_100_000);
    await rig.releasePort();
    expect(h.calls).toEqual(['rig_disconnect']);
    expect(rig.live.connected).toBe(false);
    await pass(300_000);
    expect(rig.standby).toBe('manual');
    rig.wsjtxStatus(ws());
    expect(rig.live.freqHz).toBe(21_074_000);
    await pass(1000);
    rig.wsjtxGone('WSJT-X');
    await pass(11_000);
    expect(rig.standby).toBe('none');
  });

  it('rigctld: mostra o WSJT-X, mas não para o CAT e volta assim que ele responde', async () => {
    await start('rigctld');
    rig.wsjtxStatus(ws());
    await pass(5000);
    expect(rig.standby).toBe('auto');
    expect(h.calls).toEqual([]);
    cat(false);
    expect(rig.live.connected).toBe(true);
    cat(true, 7_100_000);
    expect(rig.standby).toBe('none');
    expect(rig.live.freqHz).toBe(7_100_000);
  });
});
