import { describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
// SQLite de verdade (o do Node) no lugar do plugin do Tauri
interface Raw { exec(s: string): void; prepare(s: string): { run(...p: unknown[]): { lastInsertRowid: number | bigint }; all(...p: unknown[]): unknown[] } }
const sql = vi.hoisted(() => ({ raw: null as unknown, fail: null as RegExp | null }));
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: {
    load: async () => {
      const mod = 'node:sqlite';
      const { DatabaseSync } = (await import(/* @vite-ignore */ mod)) as { DatabaseSync: new (p: string) => Raw };
      const d = new DatabaseSync(':memory:');
      sql.raw = d;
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
import { matchConfirmation, type Confirmation } from './qsl';
import { sameContact } from './qsodiff';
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

describe('lixeira (itens 1 e 2)', () => {
  it('apagar e restaurar', async () => {
    const { s } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    const b = await s.add(Q('PY1BBB'));
    await s.removeMany([a.id!, b.id!]);
    const tr = await s.trash();
    expect(tr.map((x) => x.qso.call).sort()).toEqual(['PY1AAA', 'PY1BBB']);
    expect(tr[0].deletedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(await s.restore(a.id!)).toMatchObject({ id: a.id, call: 'PY1AAA' });
    expect((await s.trash()).length).toBe(1);
    expect((await s.all()).map((q) => q.call)).toEqual(['PY1AAA']);
  });
  it('número já usado por outro QSO: os dois ficam no log', async () => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    await s.remove(a.id!);
    raw.prepare("INSERT INTO qso (id, call, start, band, mode, data) VALUES (?, 'PY3CCC', '2026-12-11', '2m', 'SSB', ?)").run(a.id, JSON.stringify(Q('PY3CCC')));
    const r = await s.restore(a.id!);
    expect(r?.call).toBe('PY1AAA');
    expect(r?.id).not.toBe(a.id);
    expect((await s.all()).map((q) => q.call).sort()).toEqual(['PY1AAA', 'PY3CCC']);
    expect(await s.trash()).toEqual([]);
  });
  it('se a volta ao log falhar, continua na lixeira', async () => {
    const { s } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    await s.remove(a.id!);
    sql.fail = /^UPDATE qso_lixeira/;
    await expect(s.restore(a.id!)).rejects.toThrow();
    sql.fail = null;
    expect((await s.trash()).length).toBe(1);
  });
  it('exclusão que falha no meio não muda nada, nem o log nem a lixeira', async () => {
    const { s, raw } = await sqlite();
    const a = await s.add(Q('PY1AAA'));
    const b = await s.add(Q('PY1BBB'));
    raw.exec("CREATE TRIGGER falha BEFORE DELETE ON qso WHEN OLD.call = 'PY1BBB' BEGIN SELECT RAISE(ABORT, 'falha'); END");
    await expect(s.removeMany([a.id!, b.id!])).rejects.toThrow();
    expect((await s.all()).length).toBe(2);
    expect(await s.trash()).toEqual([]);
  });
});

describe('marcas no contato certo (itens 3 e 4)', () => {
  const mark = (qs: Qso[]) => (qsl as unknown as { markSent(q: Qso[], w: string): Promise<void> }).markSent(qs, 'eqsl');
  const setup = () => {
    (app as unknown as { store: unknown }).store = { update: async () => undefined, updateMany: async () => undefined };
    app.log = [Q('PY2AAA', { id: 1 }), Q('PY2CCC', { id: 2 })];
    return [...app.log];
  };
  const at = (id: number) => app.log.find((q) => q.id === id)!;
  it.each([[{ call: 'PY2BBB' }], [{ band: '70cm' }], [{ start: '2026-12-10T12:30:00Z' }], [{ mode: 'FM' }]])('mudou %o durante o envio: continua pendente', async (p) => {
    const sent = setup();
    await app.updateQso({ ...sent[0], ...p }, sent[0]);
    await mark(sent);
    expect(at(1).eqslSent).toBeUndefined();
    expect(at(2).eqslSent).toBe('Y');
  });
  it('só o comentário mudou: a marca entra', async () => {
    const sent = setup();
    await app.updateQso({ ...sent[0], comment: 'x' }, sent[0]);
    await mark(sent);
    expect(at(1)).toMatchObject({ comment: 'x', eqslSent: 'Y' });
  });
  it('marca que chega com a edição aberta não passa para o indicativo novo', async () => {
    const sent = setup();
    await mark(sent);
    await app.updateQso({ ...sent[0], call: 'PY2BBB' }, sent[0]);
    expect(at(1)).toMatchObject({ call: 'PY2BBB' });
    expect(at(1).eqslSent).toBeUndefined();
  });
  it('mesmo contato', () => {
    expect(sameContact(Q('PY2AAA'), Q('PY2AAA', { comment: 'x', lotwRcvd: 'Y' }))).toBe(true);
    expect(sameContact(Q('PY2AAA'), Q('PY2AAA', { start: '2026-11-01T10:00:00Z' }))).toBe(false);
    expect(sameContact(Q('PY2AAA'), Q('PY2AAA', { extra: { PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } }))).toBe(false);
  });
});

describe('satélite (item 5)', () => {
  const c = (sat?: string): Confirmation => ({ call: 'PY2AAA', start: '2026-12-10T12:00:00Z', band: '2m', mode: 'SSB', fields: {}, ...(sat === undefined ? {} : { sat }) });
  const terra = Q('PY2AAA', { id: 1 });
  const so50 = Q('PY2AAA', { id: 2, extra: { PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } });
  it('não cai em QSO terrestre', () => {
    expect(matchConfirmation([terra], c('SO50'))).toBeUndefined();
    expect(matchConfirmation([terra], c(''))).toBeUndefined();
    expect(matchConfirmation([terra, so50], c('SO50'))).toBe(so50);
    expect(matchConfirmation([terra, so50], c())).toBe(terra);
  });
});

describe('CSV (itens 6 e 7)', () => {
  const one = (h: string, l: string) => recordToQso(parseCsv(h + '\n' + l).records[0]);
  const H = 'CALL,QSO_DATE,TIME_ON,BAND,MODE';
  it('data que não existe é recusada mesmo com fuso', () => {
    expect(one(H, 'PY2AAA,2026-02-31,19:00-03:00,20m,SSB')).toBeFalsy();
    expect(one(H, 'PY2AAA,2026-13-01,19:00-03:00,20m,SSB')).toBeFalsy();
    expect(one(H, 'PY2AAA,2026-02-28,22:00-03:00,20m,SSB')?.start).toBe('2026-03-01T01:00:00Z');
  });
  const E = 'CALL,QSO_DATE,TIME_ON,QSO_DATE_OFF,TIME_OFF,BAND,MODE';
  it.each([
    ['PY2AAA,2026-12-16,22:00,2026-12-16T22:03:00Z,,20m,SSB', '2026-12-16T22:03:00Z'],
    ['PY2AAA,2026-12-16,23:58,2026-12-17T00:04:00Z,,20m,SSB', '2026-12-17T00:04:00Z'],
    ['PY2AAA,2026-12-16,20:58-03:00,2026-12-16T21:04:00-03:00,,20m,SSB', '2026-12-17T00:04:00Z'],
    ['PY2AAA,2026-12-16,22:00,2026-12-16T00:00:00,22:05,20m,SSB', '2026-12-16T22:05:00Z'],
    ['PY2AAA,2026-12-16,22:00,,,20m,SSB', undefined],
  ])('fim: %s', (l, end) => expect(one(E, l)?.end).toBe(end));
});
