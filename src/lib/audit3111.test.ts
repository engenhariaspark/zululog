import { describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
// SQLite de verdade (o do Node) no lugar do plugin do Tauri
interface Raw { exec(s: string): void; prepare(s: string): { run(...p: unknown[]): { lastInsertRowid: number | bigint }; all(...p: unknown[]): unknown[] } }
const sql = vi.hoisted(() => ({ raw: null as unknown, fail: null as RegExp | null, seed: '' }));
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: {
    load: async () => {
      const mod = 'node:sqlite';
      const { DatabaseSync } = (await import(/* @vite-ignore */ mod)) as { DatabaseSync: new (p: string) => Raw };
      const d = new DatabaseSync(':memory:');
      sql.raw = d;
      if (sql.seed) d.exec(sql.seed);
      const go = (q: string) => {
        if (sql.fail?.test(q)) throw new Error('disco cheio');
        return d.prepare(q.replace(/\$(\d)/g, '?$1'));
      };
      return {
        execute: async (q: string, b: unknown[] = []) => ({ lastInsertId: Number(go(q).run(...b).lastInsertRowid) }),
        select: async (q: string, b: unknown[] = []) => go(q).all(...b),
        close: async () => undefined,
      };
    },
  },
}));

import { writeAdif } from './adif';
import { app } from './app.svelte';
import { matchConfirmation, modesAgree, type Confirmation } from './qsl';

import { cluster, db, lookup } from './net.svelte';
import { openStore, type LogStore } from './store';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '2m', mode: 'SSB', extra: {}, ...x });
async function sqlite(): Promise<{ s: LogStore; raw: Raw }> {
  sql.fail = null;
  Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
  try {
    const s = await openStore();
    expect(s.kind).toBe('sqlite');
    return { s, raw: sql.raw as Raw };
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
}

const put = (raw: Raw, id: number, call: string) =>
  raw.prepare("INSERT INTO qso (id, call, start, band, mode, data) VALUES (?, ?, 'x', '2m', 'SSB', ?)").run(id, call, JSON.stringify(Q(call)));

const file = vi.hoisted(() => ({ text: '' }));
vi.mock('./fileio', async (orig) => ({ ...(await orig<object>()), pickTextFile: async () => ({ name: 'log.adi', text: file.text }) }));

describe('repetidos conferidos na vez de gravar (item 1)', () => {
  const use = (s: LogStore) => {
    (app as unknown as { store: LogStore }).store = s;
    app.log = [];
    vi.spyOn(db, 'backupNow').mockImplementation((async () => new Promise((r) => setTimeout(r, 5))) as unknown as typeof db.backupNow);
  };
  it('duas importações do mesmo arquivo ao mesmo tempo: entra uma vez', async () => {
    const { s } = await sqlite();
    use(s);
    file.text = writeAdif([Q('PY2AAA'), Q('PY2BBB'), Q('PY2BBB')], 'teste');
    const said: string[] = [];
    const spy = vi.spyOn(app, 'notify').mockImplementation((m: string) => void said.push(m));
    await Promise.all([app.importAdif(), app.importAdif()]);
    spy.mockRestore();
    expect((await s.all()).map((q) => q.call)).toEqual(['PY2AAA', 'PY2BBB']);
    expect(app.log.length).toBe(2);
    expect(said.map((m) => m.match(/^\d+/)![0]).sort()).toEqual(['0', '2']);
  });
  it('QSO gravado durante o backup da importação não entra de novo', async () => {
    const { s } = await sqlite();
    use(s);
    file.text = writeAdif([Q('PY2AAA'), Q('PY2BBB')], 'teste');
    const imp = app.importAdif();
    await Promise.all([app.addQso(Q('PY2AAA')), imp]);
    expect((await s.all()).map((q) => q.call).sort()).toEqual(['PY2AAA', 'PY2BBB']);
  });
  it('LazyLog e WSJT-X: só grava se ainda não está', async () => {
    const { s } = await sqlite();
    use(s);
    expect(await Promise.all([app.addQsoIfNew(Q('PY2AAA')), app.addQsoIfNew(Q('PY2AAA')), app.addQsoIfNew(Q('PY2BBB'))])).toEqual([true, false, true]);
    expect((await s.all()).length).toBe(2);
  });
});

describe('histórico e QSO num comando só (item 2)', () => {
  it('alteração recusada não deixa versão no histórico', async () => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    const b = await s.add(Q('PY1BBB'));
    raw.exec("CREATE TRIGGER falha BEFORE UPDATE ON qso WHEN OLD.call = 'PY1BBB' BEGIN SELECT RAISE(ABORT, 'falha'); END");
    await expect(s.updateMany([{ ...a, comment: 'x' }, { ...b, comment: 'x' }])).rejects.toThrow();
    await expect(s.update({ ...b, comment: 'x' })).rejects.toThrow();
    expect((await s.all()).map((q) => q.comment)).toEqual([undefined, undefined]);
    expect([await s.history(a.id!), await s.history(b.id!)]).toEqual([[], []]);
    raw.exec('DROP TRIGGER falha');
    await s.updateMany([{ ...a, comment: 'x' }, b]);
    expect((await s.history(a.id!)).map((h) => h.qso.comment)).toEqual([undefined]);
    expect(await s.history(b.id!)).toEqual([]);
    await s.update({ ...a, comment: 'y' }, false);
    expect((await s.history(a.id!)).length).toBe(1);
    expect((await s.all()).map((q) => q.comment)).toEqual(['y', undefined]);
  });
  it('grava também as colunas usadas na busca', async () => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    await s.update({ ...a, call: 'PY1XYZ', band: '20m', mode: 'CW', start: '2026-12-01T00:00:00Z' });
    expect(raw.prepare('SELECT call, band, mode, start FROM qso').all()).toEqual([{ call: 'PY1XYZ', band: '20m', mode: 'CW', start: '2026-12-01T00:00:00Z' }]);
  });
});

describe('modos parecidos no nome (item 3)', () => {
  it.each([
    ['PSK31', 'QPSK31', false], ['PSK63', 'QPSK63', false], ['FST4', 'FST4W', false], ['PSK31', 'PSK31R', false], ['JT65A', 'JT65B', false], ['MFSK16', 'MFSK32', false], ['FT8', 'FT4', false],
    ['BPSK31', 'PSK31', true], ['PSK', 'QPSK31', true], ['MFSK', 'FT4', true], ['JT65', 'JT65B', true], ['OLIVIA', 'OLIVIA 8/250', true], ['DATA', 'QPSK31', true], ['DIGITAL', 'RTTY', true], ['USB', 'LSB', true], ['AM', 'SSB', false],
  ])('%s × %s: %s', (a, b, ok) => {
    expect(modesAgree(a, b)).toBe(ok);
    expect(modesAgree(b, a)).toBe(ok);
  });
  it('cartão QPSK31 não confirma PSK31', () => {
    const q = Q('W1AW', { id: 1, mode: 'PSK31' });
    const c: Confirmation = { call: 'W1AW', start: q.start, band: '2m', mode: 'QPSK31', fields: {} };
    expect(matchConfirmation([q], c)).toBeUndefined();
    expect(matchConfirmation([{ ...q, mode: 'QPSK31' }], c)).toBeTruthy();
  });
});
