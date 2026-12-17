/** 0.32.1: a segunda busca do LoTW ficava em "Baixando…" até reiniciar o programa. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ go: (): Promise<Response> => new Promise(() => undefined) }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: () => net.go() }));

import cargo from '../../src-tauri/Cargo.toml?raw';
import { app } from './app.svelte';
import { qsl } from './qslsync.svelte';

const empty = 'ARRL Logbook of the World Status Report\n<PROGRAMID:4>LoTW\n<APP_LoTW_NUMREC:1>0\n<eoh>\n<APP_LoTW_EOF>\n';
const mute = () => new Promise<Response>(() => undefined);
const Q: Qso = { id: 1, call: 'K1ABC', start: '2026-01-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {} };

describe('LoTW: buscar duas vezes seguidas', () => {
  afterEach(() => vi.useRealTimers());

  it('a sessão de uma busca não vai na seguinte: o componente de internet não guarda cookies', () => {
    const line = cargo.split('\n').find((l) => l.startsWith('tauri-plugin-http'))!;
    expect(line).toContain('default-features = false');
    expect(line).not.toContain('cookies');
  });

  it('a segunda responde; e se o LoTW ficar mudo, ela desiste em 90 s e o botão volta', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-17T19:00:00Z') });
    const a = app as any;
    a.dbOpen = true;
    a.store = { updateMany: async () => undefined };
    a.log = [Q];
    qsl.cfg = { ...qsl.cfg, lotwUser: 'X1ABC', lotwPassword: 'x', since: {} };
    net.go = async () => new Response(empty);
    for (let i = 0; i < 2; i++) {
      await qsl.downloadLotw();
      expect([qsl.busy, qsl.log[0].kind]).toEqual(['', 'ok']);
    }
    expect(qsl.since('lotw')).toBe('2026-12-17');

    net.go = mute;
    const job = qsl.downloadLotw();
    await vi.advanceTimersByTimeAsync(80_000);
    expect(qsl.busy).toBe('lotw-down');
    await vi.advanceTimersByTimeAsync(15_000);
    await job;
    expect([qsl.busy, qsl.log[0].kind]).toEqual(['', 'erro']);

    // depois da muda, a próxima funciona sem reiniciar
    net.go = async () => new Response(empty);
    await qsl.downloadLotw();
    expect(qsl.log[0].kind).toBe('ok');
  });

  it('o log inteiro pode demorar: espera até 5 minutos', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-17T19:00:00Z') });
    net.go = mute;
    const job = qsl.downloadLotw(true);
    await vi.advanceTimersByTimeAsync(280_000);
    expect(qsl.busy).toBe('lotw-down');
    await vi.advanceTimersByTimeAsync(25_000);
    await job;
    expect(qsl.busy).toBe('');
  });
});
