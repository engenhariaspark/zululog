/** 0.36.2: atualização publicada sem instalador (P01) e lista do LoTW com o programa aberto por dias (P02, P03). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { http: 0, reply: undefined as string | undefined, rows: undefined as [string, string][] | undefined };
});
vi.mock('./nethttp', () => ({
  httpGo: async () => {
    h.http++;
    if (h.reply === undefined) throw new Error('sem rede');
    return { ok: true, status: 200, text: h.reply };
  },
}));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true }));
vi.mock('./idblists', () => ({ listGet: async () => h.rows, listPut: async () => {}, listDelete: async () => {} }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: async () => null }));

beforeEach(() => {
  vi.resetModules();
  h.http = 0;
  h.reply = undefined;
  vi.useFakeTimers();
  vi.setSystemTime('2026-12-23T12:00:00Z');
});

describe('P02 e P03: lista do LoTW', () => {
  const open = async () => {
    localStorage.setItem('zululog.lotwatividade', JSON.stringify({ count: 1, date: '2026-12-23' }));
    const { lotwActivity } = await import('./lotwact.svelte');
    const look = async () => {
      const r = lotwActivity.list();
      await vi.advanceTimersByTimeAsync(10);
      return r;
    };
    await look();
    return look;
  };
  it('envelhece com o programa aberto: baixa de novo, sem insistir a cada olhada', async () => {
    h.rows = [['W1AW', '2026-12-01']];
    const look = await open();
    await look();
    expect(h.http).toBe(0);
    vi.setSystemTime('2027-01-01T12:00:00Z');
    expect((await look())?.size).toBe(1);
    await look();
    expect(h.http).toBe(1);
  });
  it('sumiu do disco: baixa de novo', async () => {
    h.rows = undefined;
    const look = await open();
    await look();
    expect(h.http).toBe(1);
    vi.setSystemTime('2026-12-23T19:00:00Z');
    await look();
    expect(h.http).toBe(2);
  });
});

it('P01: versão publicada sem instalador assinado continua aparecendo', async () => {
  h.reply = JSON.stringify({ tag_name: 'v99.0.0', html_url: 'https://exemplo/v99' });
  const { updater } = await import('./update.svelte');
  await updater.check(true);
  expect([updater.available, updater.automatic, updater.latest?.version]).toEqual([true, false, '99.0.0']);
  // guardada: nas horas seguintes não some
  h.reply = undefined;
  await updater.check();
  expect([updater.available, updater.latest?.version]).toEqual([true, '99.0.0']);
  // GitHub fora do ar: não diz "em dia"; mostra o erro, e a versão já vista continua (até a 0.38.1, sumia)
  await updater.check(true);
  expect([updater.available, updater.latest?.version, !!updater.error]).toEqual([true, '99.0.0', true]);
});
