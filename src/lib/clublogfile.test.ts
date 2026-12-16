import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';

const { fetch } = vi.hoisted(() => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  Object.assign(globalThis, { localStorage: storage });
  return { fetch: vi.fn() };
});
vi.mock('@tauri-apps/plugin-http', () => ({ fetch }));

import { app } from './app.svelte';
import { qsl } from './qslsync.svelte';

const reply = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body), headers: { get: () => null } });
const log: Qso[] = Array.from({ length: 600 }, (_, i) => ({ id: i + 1, call: `PY2A${i}`, start: '2026-12-01T12:00:00Z', band: '20m', mode: 'CW', extra: {} }) as Qso);

/** Envio por arquivo ao Club Log com o servidor simulado: devolve os QSOs marcados como enviados. */
async function send(counts: object, refused: (adif: string) => boolean) {
  app.log = [...log];
  (app as unknown as { store: unknown }).store = { updateMany: async () => undefined };
  fetch.mockImplementation(async (url: string, init: { body?: string }) => {
    if (url.endsWith('/uploads')) return reply(202, { upload_id: 7, status: 'queued' });
    if (url.includes('/uploads/7')) return reply(200, { upload_id: 7, status: 'finished', ...counts });
    const { qsos } = JSON.parse(init.body!) as { qsos: { adif: string }[] };
    return reply(200, { results: qsos.map((x) => (refused(x.adif) ? { status: 'error', message: 'Bad call' } : { status: 'duplicate', qsoid: 1 })) });
  });
  const run = (qsl as unknown as { clublogFiles(c: string, t: string, q: Qso[]): Promise<void> }).clublogFiles('PR8EP', 'cl_teste', log);
  await vi.runAllTimersAsync();
  await run;
  return app.log.filter((q) => q.extra.CLUBLOG_QSO_UPLOAD_STATUS === 'Y');
}

describe('Club Log por arquivo', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fetch.mockReset();
  });

  it('o QSO recusado continua pendente e os outros são marcados', async () => {
    const marked = await send({ accepted: 599, duplicates: 0, faults: 1 }, (a) => a.includes('PY2A42 ') || a.includes('PY2A42<'));
    expect(marked).toHaveLength(599);
    expect(marked.some((q) => q.call === 'PY2A42')).toBe(false);
    expect(marked.every((q) => q.extra.CLUBLOG_QSO_UPLOAD_STATUS === 'Y')).toBe(true);
  });

  it('sem recusados marca tudo, sem conferir em lotes', async () => {
    const marked = await send({ accepted: 600, duplicates: 0, faults: 0 }, () => false);
    expect(marked).toHaveLength(600);
    expect(fetch.mock.calls.some(([u]) => String(u).includes('/qso/batch'))).toBe(false);
  });

  it('tudo recusado não marca nenhum', async () => {
    expect(await send({ accepted: 0, duplicates: 0, faults: 600 }, () => true)).toHaveLength(0);
  });
});
