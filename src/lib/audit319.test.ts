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
import { parseCsv, timeOffset } from './importers';
import { bandFixes } from './logcheck';
import { matchConfirmation, type Confirmation } from './qsl';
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

describe('corrigir a banda com a pergunta aberta (item 1)', () => {
  const list = () => [1, 2, 3, 4, 5].map((id) => Q(`PY2A${id}`, { id, band: '40m', freq: 14.2 }));
  it('comentário e marca que chegaram depois ficam; QSO que mudou fica de fora', async () => {
    noStore();
    app.log = list();
    const seen = [...app.log];
    expect(bandFixes(seen, app.log)).toMatchObject({ marked: 0, to: { length: 5 } });
    await app.updateQso({ ...seen[0], comment: 'nota', lotwRcvd: 'Y' }, seen[0]);
    await app.updateQso({ ...seen[1], call: 'PY9XX' }, seen[1]);
    await app.updateQso({ ...seen[2], freq: 7.1 }, seen[2]);
    app.log = app.log.filter((q) => q.id !== 4);
    const fix = bandFixes(seen, app.log);
    expect(fix.marked).toBe(1);
    expect(fix.to.map((q) => q.id)).toEqual([1, 5]);
    expect(await app.updateMany(fix.to, true, fix.from, true)).toEqual([]);
    const at = (id: number) => app.log.find((q) => q.id === id)!;
    expect(at(1)).toMatchObject({ band: '20m', comment: 'nota', lotwRcvd: 'Y' });
    expect(at(2)).toMatchObject({ band: '40m', call: 'PY9XX' });
    expect(at(3)).toMatchObject({ band: '40m', freq: 7.1 });
    expect(at(5).band).toBe('20m');
  });
  it('mudou já na fila de gravação: também fica de fora', async () => {
    noStore();
    app.log = list();
    const fix = bandFixes(app.log, app.log);
    const ed = app.updateQso({ ...fix.from[0], call: 'PY9XX' }, fix.from[0]);
    const [, out] = await Promise.all([ed, app.updateMany(fix.to, true, fix.from, true)]);
    expect(out.map((q) => q.call)).toEqual(['PY9XX']);
    expect(app.log.find((q) => q.id === 1)!.band).toBe('40m');
  });
});

describe('identidade antes do minuto (item 2)', () => {
  const at = (m: number) => `2026-12-10T12:${String(m).padStart(2, '0')}:00Z`;
  const c = (x: Partial<Confirmation> = {}): Confirmation => ({ call: 'W1AW', start: at(0), band: '2m', mode: 'SSB', fields: {}, ...x });
  const sat = (name?: string) => ({ extra: { PROP_MODE: 'SAT', ...(name ? { SAT_NAME: name } : {}) } });
  const vazio = Q('W1AW', { id: 1, start: at(0) });
  it('o seu indicativo', () => {
    const p = Q('W1AW', { id: 2, start: at(1), stationCall: 'PR8EP/P' });
    expect(matchConfirmation([vazio, p], c({ own: 'PR8EP/P' }))).toBe(p);
    expect(matchConfirmation([vazio, p], c())).toBe(vazio);
  });
  it('o satélite', () => {
    const s = Q('W1AW', { id: 2, start: at(1), ...sat('SO-50') });
    expect(matchConfirmation([Q('W1AW', { id: 1, start: at(0), ...sat() }), s], c({ sat: 'SO50' }))).toBe(s);
  });
  it('o indicativo e o modo', () => {
    const b = Q('W1AW/4', { id: 2, start: at(1) });
    expect(matchConfirmation([vazio, b], c({ call: 'W1AW/4' }))).toBe(b);
    const ft8 = Q('W1AW', { id: 3, start: at(0), mode: 'FT8' });
    const ft4 = Q('W1AW', { id: 4, start: at(1), mode: 'FT4' });
    expect(matchConfirmation([ft8, ft4], c({ mode: 'FT4' }))).toBe(ft4);
  });
  it('pistas que se contradizem: não escolhe', () => {
    const own = Q('W1AW/4', { id: 2, start: at(0), stationCall: 'PR8EP/P' });
    expect(matchConfirmation([vazio, own], c({ own: 'PR8EP/P' }))).toBe('ambiguous');
    const longe = Q('W1AW', { id: 3, start: at(25), stationCall: 'PR8EP/P' });
    expect(matchConfirmation([vazio, longe], c({ own: 'PR8EP/P' }))).toBe('ambiguous');
  });
  it('tudo igual: vale o mais perto, e um QSO só continua valendo', () => {
    const b = Q('W1AW', { id: 2, start: at(9) });
    expect(matchConfirmation([b, vazio], c())).toBe(vazio);
    expect(matchConfirmation([b], c())).toBe(b);
    expect(matchConfirmation([vazio], c({ own: 'PR8EP/P', call: 'W1AW/4' }))).toBe(vazio);
  });
});

describe('histórico de quem passa pela lixeira (item 3)', () => {
  const hist = async (s: LogStore, id: number) => (await s.history(id)).map((h) => `${h.qso.call} ${h.qso.comment ?? ''}`.trim());
  const edited = async (s: LogStore, call: string) => {
    const a = await s.add(Q(call));
    await s.update({ ...a, comment: 'v2' });
    return a.id!;
  };
  it('uso normal: vai e volta com o QSO', async () => {
    const { s } = await sqlite();
    const id = await edited(s, 'PY1AAA');
    const other = await edited(s, 'PY9ZZZ');
    await s.removeMany([id, other]);
    await s.restore(id);
    expect(await hist(s, id)).toEqual(['PY1AAA']);
  });
  it('número reutilizado: cada um fica com o seu', async () => {
    const { s, raw } = await sqlite();
    const id = await edited(s, 'PY1AAA');
    await s.remove(id);
    put(raw, id, 'PY3CCC');
    expect(await hist(s, id)).toEqual([]);
    await s.update(Q('PY3CCC', { id, comment: 'c2' }));
    await s.remove(id);
    put(raw, id, 'PY5EEE');
    const tr = await s.trash();
    for (const x of tr) {
      const q = await s.restore(x.qso.id!);
      expect(await hist(s, q!.id!)).toEqual([x.qso.call]);
    }
    expect(tr.length).toBe(2);
    expect(await hist(s, id)).toEqual([]);
  });
  it('esvaziar a lixeira leva o histórico dela, e só o dela', async () => {
    const { s, raw } = await sqlite();
    const id = await edited(s, 'PY1AAA');
    const live = await edited(s, 'PY2BBB');
    await s.remove(id);
    await s.emptyTrash();
    expect(raw.prepare('SELECT qso_id FROM qso_hist').all()).toEqual([{ qso_id: live }]);
  });
  it('banco vindo da 0.31.8', async () => {
    const tab = '(X INTEGER PRIMARY KEY, call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL';
    const d = (call: string) => `'${call}', 's', '2m', 'SSB', '${JSON.stringify(Q(call))}'`;
    sql.seed = `CREATE TABLE qso (id INTEGER PRIMARY KEY AUTOINCREMENT, call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE qso_lixeira ${tab.replace('X', 'qso_id')}, apagado TEXT NOT NULL);
      CREATE TABLE qso_hist (id INTEGER PRIMARY KEY AUTOINCREMENT, qso_id INTEGER NOT NULL, data TEXT NOT NULL, quando TEXT NOT NULL);
      CREATE TRIGGER qso_vai_lixeira BEFORE DELETE ON qso BEGIN SELECT 'MIN(qso_id)'; END;
      CREATE TRIGGER qso_volta_lixeira AFTER UPDATE OF apagado ON qso_lixeira BEGIN SELECT 1; END;
      INSERT INTO qso_lixeira VALUES (7, ${d('PY1AAA')}, '2999-01-01');
      INSERT INTO qso_hist (qso_id, data, quando) VALUES (7, '${JSON.stringify(Q('PY1AAA'))}', '2999-01-01')`;
    const { s, raw } = await sqlite();
    sql.seed = '';
    put(raw, 7, 'PY3CCC');
    expect(await hist(s, 7)).toEqual([]);
    expect(await hist(s, (await s.restore(7))!.id!)).toEqual(['PY1AAA']);
    await s.remove(7);
    expect((await s.trash()).map((x) => x.qso.call)).toEqual(['PY3CCC']);
  });
});

describe('AM/PM e fuso no CSV (item 4)', () => {
  const read = (t: string) => {
    const r = parseCsv(`CALL,QSO_DATE,TIME_ON,BAND,MODE\nPY2AAA,2026-12-16,${t},20m,SSB`);
    return r.badZones.length ? r.badZones[0] : recordToQso(r.records[0])?.start.slice(5, 16);
  };
  it.each([
    ['19:00', '12-16T19:00'], ['1900', '12-16T19:00'], ['19:00:30', '12-16T19:00'], ['19:00Z', '12-16T19:00'], ['19:00 UTC', '12-16T19:00'],
    ['19:00+00:00', '12-16T19:00'], ['19:00h', '12-16T19:00'], ['19:00:00.000Z', '12-16T19:00'], ['7:00 PM', '12-16T19:00'], ['7 pm', '12-16T19:00'], ['12:30 AM', '12-16T00:30'],
    ['19:00-03:00', '12-16T22:00'], ['1900-0300', '12-16T22:00'], ['19:00-3', '12-16T22:00'], ['19:00 GMT-3', '12-16T22:00'], ['19:00\u221203:00', '12-16T22:00'],
    ['7:00 PM -03:00', '12-16T22:00'], ['7:00PM-0300', '12-16T22:00'], ['10:00 p.m. -03:00', '12-17T01:00'], ['7:00 AM +05:30', '12-16T01:30'],
  ])('%s', (t, out) => expect(read(t)).toBe(out));
  it.each(['19:00+15:00', '19:00-15:00', '19:00-03:20', '19:00 BRT', '7:00 PM EST'])('%s fica de fora, com aviso', (t) => expect(read(t)).toBe(`PY2AAA ${t}`));
  it('fuso ruim só no fim, ou junto da data', () => {
    const r = parseCsv('CALL,QSO_DATE,TIME_ON,TIME_OFF,BAND,MODE\nPY2AAA,2026-12-16T19:00:00+15:00,,,20m,SSB\nPY2BBB,2026-12-16,19:00,19:05 BRT,20m,SSB\nPY2CCC,2026-12-16,19:00,19:05,20m,SSB');
    expect(r.badZones).toEqual(['PY2AAA 19:00:00+15:00', 'PY2BBB 19:05 BRT']);
    expect(r.records.map((x) => x.CALL)).toEqual(['PY2CCC']);
  });
  it('timeOffset', () => {
    expect(timeOffset('19:00-3:30')).toBe(-210);
    expect(timeOffset('19:00 EST')).toBeNull();
  });
});
