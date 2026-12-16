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

import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import cty from '../data/cty.csv?raw';
import { completeFromLookup, lookupCall } from './bulkfill';
import { setField } from './bulkedit';
import { rebaseQso } from './qsodiff';
import { bandFix } from './logcheck';
import { applyConfirmations, matchConfirmation, modesAgree, type Confirmation } from './qsl';
import { qsl } from './qslsync.svelte';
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
const noStore = () => ((app as unknown as { store: unknown }).store = { update: async () => undefined, updateMany: async () => undefined });

const at = (id = 1) => app.log.find((q) => q.id === id)!;
const load = (...qs: Qso[]) => {
  noStore();
  app.log = qs;
  return app.log[0];
};

describe('lote calculado na vez de gravar, com uma edição na frente da fila (itens 1 e 2)', () => {
  it('banda: a frequência corrigida no meio não ganha a banda da antiga', async () => {
    const a = load(Q('PY2AAA', { id: 1, band: '40m', freq: 14.2 }));
    const ed = app.updateQso({ ...a, freq: 7.1 }, a);
    const r = await app.changeMany([a], bandFix);
    await ed;
    expect(at()).toMatchObject({ freq: 7.1, band: '40m' });
    expect(r).toMatchObject({ done: [], skipped: [{ id: 1 }] });
  });
  it('país: sai do indicativo de agora', async () => {
    app.cty = CtyDb.parse(cty);
    const a = load(Q('PY2AAA', { id: 1 }));
    const ed = app.updateQso({ ...a, call: 'W1AW' }, a);
    await app.changeMany([a], (cur) => app.refreshEntity(cur));
    await ed;
    expect(at()).toMatchObject({ call: 'W1AW', dxcc: 291 });
  });
  it('ficha do QRZ: não vai para o indicativo novo, nem por cima do que foi digitado', async () => {
    const a = load(Q('PY2AAA', { id: 1 }), Q('PY2AAA', { id: 2 }), Q('PY2AAA', { id: 3 }));
    const seen = [...app.log];
    const eds = [app.updateQso({ ...a, call: 'W1AW' }, a), app.updateQso({ ...seen[1], name: 'Ana' }, seen[1])];
    const { done } = await app.changeMany(seen, (cur) => {
      if (lookupCall(cur.call) !== 'PY2AAA') return undefined;
      const r = completeFromLookup(cur, { call: 'PY2AAA', name: 'Joao', grid: 'GG66' } as Parameters<typeof completeFromLookup>[1]);
      return r.fields.length ? r.qso : cur;
    });
    await Promise.all(eds);
    expect(at(1).name).toBeUndefined();
    expect(at(1).grid).toBeUndefined();
    expect(at(2)).toMatchObject({ name: 'Ana', grid: 'GG66' });
    expect(at(3)).toMatchObject({ name: 'Joao', grid: 'GG66' });
    expect(done.map((q) => q.id)).toEqual([2, 3]);
  });
  it('trocar a banda em lote guarda ou tira a frequência de agora', async () => {
    const a = load(Q('PY2AAA', { id: 1, band: '40m', freq: 7.1 }));
    const ed = app.updateQso({ ...a, freq: 14.2 }, a);
    await app.changeMany([a], (cur) => setField(cur, 'band', '20m'));
    await ed;
    expect(at()).toMatchObject({ freq: 14.2, band: '20m' });
  });
  it('confirmação não troca o grid digitado enquanto ela esperava', async () => {
    const a = load(Q('PY2AAA', { id: 1 }));
    const ed = app.updateQso({ ...a, grid: 'GG77' }, a);
    const c: Confirmation = { call: 'PY2AAA', start: a.start, band: '2m', mode: 'SSB', fields: { GRIDSQUARE: 'GG66' } };
    await (qsl as unknown as { applyConfs(c: Confirmation[], w: string): Promise<unknown> }).applyConfs([c], 'lotw');
    await ed;
    expect(at()).toMatchObject({ grid: 'GG77', lotwRcvd: 'Y' });
  });
  it('edição salva por cima de um lote não mistura banda com frequência nem indicativo com país', () => {
    const b = Q('PY2AAA', { band: '40m', freq: 14.2, country: 'Brazil', dxcc: 108 });
    expect(rebaseQso(b, { ...b, freq: 7.1 }, { ...b, band: '20m', comment: 'x' })).toMatchObject({ band: '40m', freq: 7.1, comment: 'x' });
    expect(rebaseQso(b, { ...b, comment: 'y' }, { ...b, band: '20m' })).toMatchObject({ band: '20m', freq: 14.2, comment: 'y' });
    expect(rebaseQso(b, { ...b, call: 'XX', country: undefined, dxcc: undefined }, { ...b, cqz: 11 })).toEqual({ ...Q('XX', { band: '40m', freq: 14.2 }) });
  });
  it('gravar, importar e apagar também esperam a vez', async () => {
    let n = 10;
    const slow = () => new Promise<void>((r) => setTimeout(r, 5));
    load(Q('PY2AAA', { id: 1 }), Q('PY2BBB', { id: 2 }));
    (app as unknown as { store: unknown }).store = { update: slow, updateMany: slow, remove: slow, add: async (q: Qso) => (await slow(), { ...q, id: n++ }) };
    const a = at(1);
    await Promise.all([app.updateQso({ ...a, comment: 'x' }, a), app.addQso(Q('PY2CCC')), app.deleteQso(at(2)), app.changeLog((log) => log.map((q) => ({ ...q, name: 'N' })))]);
    expect(app.log.map((q) => [q.call, q.comment, q.name])).toEqual([['PY2AAA', 'x', 'N'], ['PY2CCC', undefined, 'N']]);
  });
});

describe('histórico de banco antigo com número repetido (item 3)', () => {
  it('cada versão vai para o indicativo dela; na dúvida, para ninguém', async () => {
    const tab = 'call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL';
    const d = (c: string, x: Partial<Qso> = {}) => `'${c}', 's', '2m', 'SSB', '${JSON.stringify(Q(c, x))}'`;
    const h = (id: number, data: string) => `INSERT INTO qso_hist (qso_id, data, quando) VALUES (${id}, '${data}', '2999-01-01');`;
    const v = (c: string) => JSON.stringify(Q(c));
    sql.seed = `CREATE TABLE qso (id INTEGER PRIMARY KEY AUTOINCREMENT, ${tab}); CREATE TABLE qso_lixeira (qso_id INTEGER PRIMARY KEY, ${tab}, apagado TEXT NOT NULL);
      CREATE TABLE qso_hist (id INTEGER PRIMARY KEY AUTOINCREMENT, qso_id INTEGER NOT NULL, data TEXT NOT NULL, quando TEXT NOT NULL);
      INSERT INTO qso VALUES (7, ${d('PY3CCC')}); INSERT INTO qso_lixeira VALUES (7, ${d('PY1AAA')}, '2999-01-01'); ${h(7, v('PY1AAA'))} ${h(7, v('PY3CCC'))} ${h(7, v('PY9ZZZ'))} ${h(7, 'estragado')}
      INSERT INTO qso VALUES (8, ${d('PY4DDD')}); INSERT INTO qso_lixeira VALUES (8, ${d('PY4DDD', { comment: 'outro' })}, '2999-01-01'); ${h(8, v('PY4DDD'))}
      INSERT INTO qso VALUES (9, ${d('PY5EEE')}); ${h(9, v('PY5OLD'))}`;
    const { s, raw } = await sqlite();
    sql.seed = '';
    const hist = async (id: number) => (await s.history(id)).map((x) => x.qso.call);
    expect(await hist(7)).toEqual(['PY3CCC']);
    expect(await hist(8)).toEqual([]);
    expect(await hist(9)).toEqual(['PY5OLD']);
    expect(await hist((await s.restore(7))!.id!)).toEqual(['PY1AAA']);
    expect(raw.prepare("SELECT count(*) AS n FROM qso_hist WHERE qso_id LIKE 'duvida:%'").all()).toEqual([{ n: 3 }]);
  });
});

describe('modo diferente (item 4)', () => {
  it.each([
    ['FT8', 'FT4', false], ['RTTY', 'FT8', false], ['PSK31', 'PSK63', false], ['SSB', 'FM', false], ['CW', 'SSB', false], ['PSK', 'FT8', false],
    ['FT8', 'DATA', true], ['FT4', 'MFSK', true], ['PSK31', 'PSK', true], ['BPSK31', 'PSK31', true], ['JT65', 'JT65B', true], ['SSB', 'USB', true], ['LSB', 'USB', true], ['FT8', 'ft8', true],
  ])('%s × %s: %s', (a, b, ok) => {
    expect(modesAgree(a, b)).toBe(ok);
    expect(modesAgree(b, a)).toBe(ok);
  });
  it('o cartão fica para conferir, dizendo o modo que está no log', () => {
    const q = Q('W1AW', { id: 1, mode: 'FT8' });
    const c: Confirmation = { call: 'W1AW', start: q.start, band: '2m', mode: 'FT4', fields: {} };
    expect(matchConfirmation([q], c)).toBeUndefined();
    const r = applyConfirmations([q], [c, { ...c, call: 'K1XX' }], 'eqsl');
    expect(r.changed).toEqual([]);
    expect(r.missing.map((m) => m.otherMode)).toEqual(['FT8', undefined]);
  });
});
