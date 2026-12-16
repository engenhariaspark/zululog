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
import { recordToQso } from './adif';
import { parseCsv } from './importers';
import { matchConfirmation, parseConfirmations, type Confirmation } from './qsl';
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
const calls = async (s: LogStore) => (await s.all()).map((q) => q.call).sort();

describe('lixeira com número repetido (itens 1 e 2)', () => {
  it('apagar outro QSO com o mesmo número não troca o que estava lá, e os dois voltam', async () => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    await s.remove(a.id!);
    for (const c of ['PY2BBB', 'PY3CCC']) {
      put(raw, a.id!, c);
      await s.remove(a.id!);
    }
    const tr = await s.trash();
    expect(tr.map((x) => x.qso.call).sort()).toEqual(['PY1AAA', 'PY2BBB', 'PY3CCC']);
    for (const x of tr) {
      const q = await s.restore(x.qso.id!);
      expect(q?.call).toBe(x.qso.call);
      expect(q!.id).toBeGreaterThan(0);
    }
    expect(await calls(s)).toEqual(['PY1AAA', 'PY2BBB', 'PY3CCC']);
    expect(new Set((await s.all()).map((q) => q.id)).size).toBe(3);
    expect(await s.trash()).toEqual([]);
  });
  it.each([[false], [true]])('falha no meio da volta não deixa metade, e repetir não duplica (número ocupado: %s)', async (busy) => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    await s.remove(a.id!);
    if (busy) put(raw, a.id!, 'PY3CCC');
    const before = await calls(s);
    // falha depois do INSERT no log, ao tirar da lixeira
    raw.exec("CREATE TRIGGER falha BEFORE DELETE ON qso_lixeira BEGIN SELECT RAISE(ABORT, 'falha'); END");
    await expect(s.restore(a.id!)).rejects.toThrow();
    expect(await calls(s)).toEqual(before);
    expect((await s.trash()).map((x) => x.deletedAt)[0]).toMatch(/^\d{4}-/);
    raw.exec('DROP TRIGGER falha');
    expect((await s.restore(a.id!))?.call).toBe('PY1AAA');
    expect(await s.restore(a.id!)).toBeUndefined();
    expect(await calls(s)).toEqual([...before, 'PY1AAA'].sort());
  });
});

it('banco aberto antes pela 0.31.7: o gatilho antigo é trocado', async () => {
  sql.seed = `CREATE TABLE qso (id INTEGER PRIMARY KEY AUTOINCREMENT, call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE qso_lixeira (qso_id INTEGER PRIMARY KEY, call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL, apagado TEXT NOT NULL);
    CREATE TRIGGER qso_vai_lixeira BEFORE DELETE ON qso BEGIN INSERT OR REPLACE INTO qso_lixeira VALUES (OLD.id, OLD.call, OLD.start, OLD.band, OLD.mode, OLD.data, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')); END`;
  const { s, raw } = await sqlite();
  sql.seed = '';
  for (const c of ['PY1AAA', 'PY2BBB']) {
    put(raw, 1, c);
    await s.remove(1);
  }
  expect((await s.trash()).map((x) => x.qso.call).sort()).toEqual(['PY1AAA', 'PY2BBB']);
});

describe('confirmação baixada durante uma edição (item 4)', () => {
  const apply = (c: Confirmation[]) => (qsl as unknown as { applyConfs(c: Confirmation[], w: string): Promise<{ changed: number; unmatched: number }> }).applyConfs(c, 'lotw');
  const conf = (call: string): Confirmation => ({ call, start: '2026-12-10T12:00:00Z', band: '2m', mode: 'SSB', fields: {} });
  const slow = () => new Promise((r) => setTimeout(r, 5));
  const setup = () => {
    (app as unknown as { store: unknown }).store = { update: slow, updateMany: slow };
    app.log = [Q('PY2AAA', { id: 1 }), Q('PY2CCC', { id: 2 })];
    qsl.report = null;
    return app.log[0];
  };
  const at = (id: number) => app.log.find((q) => q.id === id)!;
  it('o QSO virou outro contato: não é marcado, e a confirmação fica para conferir', async () => {
    const a = setup();
    const ed = app.updateQso({ ...a, call: 'PY2BBB' }, a);
    const [, r] = await Promise.all([ed, apply([conf('PY2AAA'), conf('PY2CCC')])]);
    expect(at(1).lotwRcvd).toBeUndefined();
    expect(at(2).lotwRcvd).toBe('Y');
    expect(r).toEqual({ changed: 1, unmatched: 1 });
    expect(qsl.report!.rows.map((x) => x.qso.call)).toEqual(['PY2CCC']);
    expect(qsl.report!.missing.map((x) => x.call)).toEqual(['PY2AAA']);
  });
  it('só o comentário mudou: a confirmação entra uma vez', async () => {
    const a = setup();
    const [, r] = await Promise.all([app.updateQso({ ...a, comment: 'x' }, a), apply([conf('PY2AAA')])]);
    expect(at(1)).toMatchObject({ comment: 'x', lotwRcvd: 'Y' });
    expect(r).toEqual({ changed: 1, unmatched: 0 });
    expect(qsl.report!.rows.length).toBe(1);
  });
});

describe('o seu próprio indicativo (item 5)', () => {
  const casa = Q('W1AW', { id: 1, stationCall: 'PR8EP' });
  const movel = Q('W1AW', { id: 2, stationCall: 'PR8EP/P' });
  const sem = Q('W1AW', { id: 3 });
  const c = (own?: string): Confirmation => ({ call: 'W1AW', start: casa.start, band: '2m', mode: 'SSB', fields: {}, ...(own ? { own } : {}) });
  it('vai para o QSO feito com ele', () => {
    expect(matchConfirmation([casa, movel], c('PR8EP/P'))).toBe(movel);
    expect(matchConfirmation([movel, casa], c('PR8EP'))).toBe(casa);
    expect(matchConfirmation([sem, movel], c('PR8EP/P'))).toBe(movel);
    expect(matchConfirmation([sem], c('PR8EP/P'))).toBe(sem);
    expect(matchConfirmation([casa], c('PR8EP/P'))).toBeUndefined();
  });
  it('sem essa informação e com duas estações possíveis, não escolhe', () => {
    expect(matchConfirmation([casa, movel], c())).toBe('ambiguous');
    expect(matchConfirmation([casa], c())).toBe(casa);
    expect(matchConfirmation([casa, sem], c())).toBe(casa);
  });
  it('lê do arquivo do LoTW', () => {
    const f = (x: string) => parseConfirmations(`<EOH><CALL:4>W1AW${x}<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:2>2m<MODE:3>SSB<QSL_RCVD:1>Y<EOR>`, 'lotw')[0].own;
    expect(f('<STATION_CALLSIGN:7>pr8ep/p')).toBe('PR8EP/P');
    expect(f('<APP_LoTW_OWNCALL:5>PR8EP')).toBe('PR8EP');
    expect(f('<STATION_CALLSIGN:6>W1AW/1')).toBeUndefined();
    expect(f('')).toBeUndefined();
  });
});

describe('24:00 no CSV (item 6)', () => {
  const one = (t: string) => recordToQso(parseCsv(`CALL,QSO_DATE,TIME_ON,BAND,MODE\nPY2AAA,2026-12-16,${t},20m,SSB`).records[0]);
  it.each(['24:00', '24:00-03:00', '24:00Z', '2400-0300'])('%s é recusado', (t) => expect(one(t)).toBeFalsy());
  it('23:59 e 00:00 valem', () => {
    expect(one('23:59-03:00')?.start).toBe('2026-12-17T02:59:00Z');
    expect(one('00:00+03:00')?.start).toBe('2026-12-15T21:00:00Z');
  });
});
