// @ts-nocheck: os testes entram em campos privados
/** Aviso de que o programa fechou por uma falha na última vez (falhas.rs). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } });
  return { inv: async (_c): Promise<any> => null };
});
vi.mock('./native', () => ({ invoke: (c) => h.inv(c), listen: async () => () => {} }));
vi.mock('./store', async (o) => ({ ...(await o()), isTauri: () => true }));
import { app } from './app.svelte';

const F = { quando: '2026-12-28 18:24:11Z', arquivo: 'C:\\x\\zululog-falhas.txt' };
beforeEach(() => { vi.useFakeTimers(); app.toast = null; });
afterEach(() => { vi.useRealTimers(); });

describe('falha da última vez', () => {
  it('avisa a hora e o arquivo', async () => {
    h.inv = async (c) => (c === 'falha_anterior' ? F : null);
    await app.lastCrash();
    expect(app.toast.kind).toBe('erro');
    expect(app.toast.text).toContain('2026-12-28 18:24:11 (UTC)');
    expect(app.toast.text).toContain(F.arquivo);
  });
  it('sem falha, ou se a pergunta der erro, não diz nada', async () => {
    h.inv = async () => null;
    await app.lastCrash();
    h.inv = async () => { throw new Error('x'); };
    await app.lastCrash();
    expect(app.toast).toBeNull();
  });
  it('espera o aviso que já está na tela', async () => {
    h.inv = async () => F;
    app.notify('Não consegui abrir o log', 'erro');
    await app.lastCrash();
    expect(app.toast.text).toBe('Não consegui abrir o log');
    vi.advanceTimersByTime(9500);
    expect(app.toast.text).toContain(F.arquivo);
  });
});
