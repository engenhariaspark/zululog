// @ts-nocheck: os testes entram em campos privados
import { beforeEach, expect, it, vi } from 'vitest';
const T = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k) => m.get(k) ?? null,
      // como no Edge: só uns 5 milhões de letras
      setItem: (k, v) => {
        if (k.length + v.length > 5_242_880) throw new Error('QuotaExceededError');
        m.set(k, v);
      },
      removeItem: (k) => void m.delete(k),
    },
  });
  return { idb: new Map(), calls: [], saveFails: '', sent: [] };
});
vi.mock('./store', async (orig) => ({ ...(await orig()), isTauri: () => true }));
vi.mock('./idblists', () => ({ listPut: async (k, v) => void T.idb.set(k, v), listGet: async (k) => T.idb.get(k), listDelete: async (k) => void T.idb.delete(k) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c, a) => void T.calls.push([c, a]) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async () => 'C:/x/log.csv', open: async () => null }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  writeTextFile: async () => {
    if (T.saveFails) throw T.saveFails;
  },
}));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u, o) => (T.sent.push([u, JSON.parse(o.body).chat_id]), new Response('{}')) }));
import { alerts } from './alerts.svelte';
import { app } from './app.svelte';
import { PRINT_KEY } from './qslprint';

beforeEach(() => {
  T.calls.length = T.sent.length = 0;
  T.saveFails = '';
  app.toast = null;
});

it('impressão maior que o localStorage abre inteira e não ocupa o lugar das configurações', async () => {
  const html = 'x'.repeat(8_000_000);
  await app.print(html, 'teste');
  expect(app.toast).toBeNull();
  expect(T.idb.get(PRINT_KEY)).toHaveLength(8_000_000);
  expect(localStorage.getItem(PRINT_KEY)).toBeNull();
  expect(T.calls.map((c) => c[0])).toEqual(['abrir_janela']);
});

it('arquivo que não deu para salvar avisa; o ADIF não diz que exportou', async () => {
  T.saveFails = 'os error 32';
  expect(await app.saveText('t', 'dxcc.csv', 'csv', 'a')).toBeNull();
  expect([app.toast.kind, app.toast.text.includes('dxcc.csv'), app.toast.text.includes('os error 32')]).toEqual(['erro', true, true]);
  app.toast = null;
  await app.exportAdif();
  expect(app.toast.kind).toBe('erro');
  T.saveFails = '';
  expect(await app.saveText('t', 'dxcc.csv', 'csv', 'a')).toBe('C:/x/log.csv');
});

it('teste do Telegram usa os dados da tela e não mexe nos que estão em uso', async () => {
  alerts.cfg.telegramToken = 'velho';
  alerts.cfg.telegramChat = '1';
  await alerts.telegram('oi', { telegramToken: 'novo', telegramChat: '2' });
  await alerts.telegram('oi');
  expect(T.sent).toEqual([['https://api.telegram.org/botnovo/sendMessage', '2'], ['https://api.telegram.org/botvelho/sendMessage', '1']]);
  expect(alerts.cfg.telegramToken).toBe('velho');
});
