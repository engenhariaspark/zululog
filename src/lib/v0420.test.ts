// @ts-nocheck: os testes entram em campos privados
/** 0.42.0: medidores do FT-710. */
import { describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { calls: [] as any[] };
});
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('./native', () => ({ invoke: async (c: string, a: any) => void h.calls.push([c, a]), listen: async () => () => undefined }));
import { SwrAlarm, sUnit, swr, swrLimitOf, watts } from './meters';
import { rig } from './rig.svelte';
import { rigPanel } from './rigpanel.svelte';

const tx = (po: number, s: number) => ({ tx: true, s: null, po, swr: s, alc: 30 });
const rx = (s: number) => ({ tx: false, s, po: null, swr: null, alc: null });

describe('escalas', () => {
  it('watts, SWR e S', () => {
    expect([0, 27, 94, 147, 176, 205, 255].map(watts)).toEqual([0, 5, 25, 50, 75, 100, 100]);
    expect([0, 26, 52, 89, 126, 173, 236].map(swr)).toEqual([1, 1.2, 1.5, 2, 3, 4, 5]);
    expect([0, 12, 65, 112, 130, 150, 190, 255].map(sUnit)).toEqual(['S0', 'S1', 'S5', 'S8', 'S9', 'S9+10', 'S9+30', 'S9+60']);
    for (const f of [watts, swr]) for (let i = 1; i < 256; i++) expect(f(i)).toBeGreaterThanOrEqual(f(i - 1));
    expect([undefined, 0, 2, 7, '2'].map(swrLimitOf)).toEqual([3, 0, 2, 3, 3]);
  });
});

describe('alarme de SWR', () => {
  it('duas leituras seguidas, e não repete sem parar', () => {
    const a = new SwrAlarm();
    const seq = (v: any[], t0 = 0, lim = 3) => v.map((x, i) => a.feed(x, lim, t0 + i * 250));
    expect(seq([tx(147, 130), tx(147, 50), tx(147, 130), tx(147, 130), tx(147, 130)])).toEqual([false, false, false, true, false]);
    // CW: vai e volta do RX, continua alto: só de novo depois de 20 s
    expect(seq([rx(80), tx(147, 130), rx(80), tx(147, 130)], 5000)).toEqual([false, false, false, false]);
    expect(seq([tx(147, 130)], 30_000)).toEqual([true]);
    // melhorou e piorou de novo: avisa logo
    expect(seq([tx(147, 20), tx(147, 140), tx(147, 140)], 31_000)).toEqual([false, false, true]);
  });
  it('pausa da fala, RX, desligado e leitura faltando não avisam', () => {
    const a = new SwrAlarm();
    for (const v of [tx(5, 255), rx(200), { ...tx(147, 200), swr: null }, { ...tx(147, 200), po: null }]) expect([a.feed(v, 3, 0), a.feed(v, 3, 250), a.feed(v, 3, 500)]).toEqual([false, false, false]);
    expect([a.feed(tx(147, 255), 0, 0), a.feed(tx(147, 255), 0, 250)]).toEqual([false, false]);
  });
});

describe('na barra', () => {
  it('pico da potência, última marcação em RX, alarme e liga/desliga', async () => {
    rig.rigs = { profiles: [{ id: 'a', name: 'FT-710', kind: 'yaesu' }], active: 'a' } as any;
    expect([rigPanel.metersOn, rigPanel.swrLimit]).toEqual([true, 3]);
    const on = vi.fn();
    rigPanel.onSwr = on;
    rigPanel.feed(rx(130), 0);
    expect(rigPanel.meter.s).toBeNull(); // a barra não está na tela
    const bar = {};
    await rigPanel.watch(bar, true);
    expect(h.calls.at(-1)).toEqual(['rig_panel_watch', { on: true, meters: true }]);
    rigPanel.feed(rx(130), 0);
    rigPanel.feed(tx(205, 26), 1000);
    rigPanel.feed(tx(94, 26), 1500);
    expect(rigPanel.meter).toEqual({ tx: true, s: 130, po: 205, swr: 26, alc: 30 });
    rigPanel.feed(tx(94, 26), 2300);
    rigPanel.feed(tx(2, 255), 2500); // pausa: o SWR de mentira não entra
    expect([rigPanel.meter.po, rigPanel.meter.swr]).toEqual([94, 26]);
    rigPanel.feed(rx(80), 2700);
    expect(rigPanel.meter).toEqual({ tx: false, s: 80, po: 94, swr: 26, alc: 30 });
    rigPanel.feed(tx(147, 173), 3000);
    rigPanel.feed(tx(147, 173), 3250);
    expect(on.mock.calls).toEqual([[4, 50]]);
    rigPanel.toggleMeters();
    await new Promise((r) => setTimeout(r, 5));
    expect([rigPanel.metersOn, rigPanel.meter.po, h.calls.at(-1)[1]]).toEqual([false, null, { on: true, meters: false }]);
    rigPanel.setSwrLimit(2);
    expect(rig.active?.swrAlarm).toBe(2);
    await rigPanel.watch(bar, false);
  });
});
