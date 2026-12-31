/**
 * Onde o log fica guardado.
 * - No programa (Tauri): arquivo SQLite zululog.db na pasta de dados do app.
 * - No navegador (só para desenvolver a tela): localStorage.
 * O log inteiro também fica em memória: 100 mil QSOs cabem com folga.
 */
import { cleanStatus } from './status';
import { fromAdifMode } from './bands';
import { canonUtc } from './utc';
export { canonUtc };
import { currentLogFile, sqliteUrl } from './logfile';
import { t } from './i18n';
import type { Qso } from './types';

/** QSO apagado que ainda pode voltar. */
export interface TrashItem {
  qso: Qso;
  /** quando foi apagado (ISO, UTC) */
  deletedAt: string;
}

/** Como o QSO estava antes de uma alteração. */
export interface HistItem {
  qso: Qso;
  /** quando foi alterado (ISO, UTC) */
  changedAt: string;
}

/** Quanto tempo a lixeira e o histórico guardam. */
export const KEEP_DAYS = 365;

export interface LogStore {
  readonly kind: 'sqlite' | 'browser';
  /** Números dos QSOs que não deu para ler na última leitura (dado estragado no banco). */
  skipped?: number[];
  all(): Promise<Qso[]>;
  add(q: Qso): Promise<Qso>;
  /** Grava vários de uma vez: ou entram todos, ou nenhum. */
  updateMany(qs: Qso[], history?: boolean): Promise<void>;
  /** `history`: guarda a versão anterior (falso nas confirmações automáticas do LoTW/eQSL…). */
  update(q: Qso, history?: boolean): Promise<void>;
  /** Apaga o QSO, mas ele vai para a lixeira. */
  remove(id: number): Promise<void>;
  /** Apaga vários de uma vez (todos ou nenhum). */
  removeMany(ids: number[]): Promise<void>;
  /** Itens da lixeira que não deu para ler na última leitura. */
  trashSkipped?: number;
  /** Lixeira, mais recentes primeiro. */
  trash(): Promise<TrashItem[]>;
  /** Volta da lixeira para o log, com o mesmo número (ou um novo, se ele já for de outro QSO). */
  restore(id: number): Promise<Qso | undefined>;
  /** Esvazia a lixeira (sem volta). */
  emptyTrash(): Promise<void>;
  /** Versões anteriores de um QSO, mais recentes primeiro. */
  history(id: number): Promise<HistItem[]>;
  addMany(qs: Qso[]): Promise<Qso[]>;
  /** Uma importação: os QSOs que ela muda e os que ela põe, tudo ou nada. Devolve o log inteiro. */
  importMany(changed: Qso[], fresh: Qso[]): Promise<Qso[]>;
  /** Copia o banco inteiro para um arquivo novo (só no SQLite). */
  backupTo?(path: string): Promise<void>;
  /** Confere o arquivo e, se está inteiro, compacta e otimiza (só no SQLite). */
  maintain?(): Promise<DbCheck>;
}

/** Resultado da manutenção do banco. */
export interface DbCheck {
  /** o SQLite achou o arquivo inteiro */
  ok: boolean;
  /** o que o integrity_check respondeu quando não está "ok" (até 10 linhas) */
  problems: string[];
  /** tamanho em bytes antes e depois de compactar (iguais quando não compactou) */
  before: number;
  after: number;
}

/** Linhas do PRAGMA integrity_check → problemas (vazio = arquivo inteiro). */
export function integrityProblems(rows: Record<string, unknown>[]): string[] {
  const lines = rows.map((r) => String(Object.values(r)[0] ?? '').trim()).filter(Boolean);
  return lines.length === 1 && lines[0].toLowerCase() === 'ok' ? [] : lines.length ? lines.slice(0, 10) : [t('sem resposta do integrity_check')];
}

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

function strip(q: Qso): Omit<Qso, 'id'> {
  const { id: _id, ...rest } = q;
  return rest;
}

const nowIso = () => new Date().toISOString().slice(0, 19) + 'Z';
const cutoffIso = () => new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 19) + 'Z';

/** Campos de texto e de número que o resto do programa usa sem conferir. */
const TEXT = ['end', 'submode', 'rstSent', 'rstRcvd', 'name', 'qth', 'grid', 'comment', 'country', 'cont', 'qslSent', 'qslRcvd', 'lotwSent', 'lotwRcvd', 'eqslSent', 'eqslRcvd', 'stationCall', 'myGrid'];
const NUMBER = ['freq', 'dxcc', 'cqz', 'ituz', 'txPwr'];

/** QSO gravado por fora pode vir sem campos ou com o tipo errado (número no lugar de texto): aqui ele fica como o programa espera. */
function normalize(q: Qso): Qso {
  const o = { ...q } as unknown as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined);
  for (const k of ['band', 'mode']) o[k] = text(o[k]) ?? '';
  for (const k of TEXT) if (k in o && typeof o[k] !== 'string') o[k] = text(o[k]);
  for (const k of NUMBER)
    // 1e309 num JSON vira infinito: também não é número
    if (k in o && !Number.isFinite(o[k])) {
      const n = typeof o[k] === 'string' && o[k].trim() ? Number(o[k]) : NaN;
      o[k] = Number.isFinite(n) ? n : undefined;
    }
  const x = o.extra;
  const fields = x && typeof x === 'object' && !Array.isArray(x) ? Object.entries(x) : [];
  o.extra = Object.fromEntries(fields.map(([k, v]) => [k, text(v)]).filter(([, v]) => v !== undefined));
  // uma forma só para modo e hora: MFSK+FT4 é FT4, USB é SSB+USB, "12:00" é "12:00:00Z"; senão o mesmo QSO
  // parece outro na hora de achar repetido, e o ADIF exportado sai com hora inválida (0.34.3)
  const md = fromAdifMode(String(o.mode), typeof o.submode === 'string' ? o.submode : undefined);
  if (md.mode !== o.mode || md.submode !== o.submode) [o.mode, o.submode] = [md.mode, md.submode];
  o.start = canonUtc(String(o.start)) ?? o.start;
  if (typeof o.end === 'string') o.end = canonUtc(o.end);
  return cleanStatus(o as unknown as Qso);
}

/**
 * Linhas do banco → QSOs. Uma linha estragada fica de fora (o número vai para `skipped`)
 * em vez de impedir o log inteiro de abrir; ela continua no arquivo e nos backups.
 */
export function readRows(rows: { id: number; data: string }[], skipped: number[]): Qso[] {
  skipped.length = 0;
  const out: Qso[] = [];
  for (const r of rows) {
    try {
      const q = JSON.parse(r.data) as Qso;
      if (!q || typeof q !== 'object' || typeof q.call !== 'string' || typeof q.start !== 'string') throw new Error('sem indicativo/data');
      // JSON certo não basta: indicativo vazio ou data que não existe estragam estatística, diploma e ADIF (0.34.2)
      if (!q.call.trim() || !validStart(q.start)) throw new Error('indicativo ou data inválidos');
      out.push({ ...normalize(q), id: r.id });
    } catch {
      skipped.push(r.id);
    }
  }
  return out;
}

/** Data e hora UTC que existem de fato ("2026-02-30" não passa). */
export function validStart(s: string): boolean {
  return canonUtc(s) !== undefined;
}


/** Um QSO guardado como texto; undefined se o texto está estragado. */
function readQso(data: string, id: number): Qso | undefined {
  return readRows([{ id, data }], [])[0];
}

/** QSOs como um só parâmetro JSON: um comando SQL grava todos, e um comando é tudo ou nada. */
const pack = (qs: Qso[]) => JSON.stringify(qs.map((q) => ({ id: q.id, call: q.call, start: q.start, band: q.band, mode: q.mode, data: JSON.stringify(strip(q)) })));

/** Exportada só para os testes; o programa abre pelo openStore. */
export class SqliteStore implements LogStore {
  readonly kind = 'sqlite' as const;
  // tipo do plugin carregado sob demanda, para a tela abrir também fora do Tauri
  constructor(private db: { execute: (q: string, b?: unknown[]) => Promise<{ lastInsertId?: number }>; select: <T>(q: string, b?: unknown[]) => Promise<T> }) {}

  static async open(): Promise<SqliteStore> {
    const { default: Database } = await import('@tauri-apps/plugin-sql');
    const file = currentLogFile();
    const db = await Database.load(sqliteUrl(file));
    try {
      await SqliteStore.prepare(db, file);
    } catch (e) {
      // sem isto o arquivo recusado continuava preso pelo programa
      await db.close().catch(() => undefined);
      throw e;
    }
    return new SqliteStore(db as never);
  }

  private static async prepare(db: { execute: (q: string, b?: unknown[]) => Promise<unknown>; select: <T>(q: string, b?: unknown[]) => Promise<T> }, file: string) {
    // só leitura até aqui embaixo: um banco que não é do Papa Yankee Logger não ganha tabela, índice nem gatilho
    if (file) {
      // não mexer num banco de outro programa (ex.: o .SQLite do Log4OM)
      const tabs = await db.select<{ name: string }[]>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
      if (tabs.length && !tabs.some((x) => x.name === 'qso')) {
        throw new Error(t('{0} não é um log do Papa Yankee Logger (é de outro programa). Para trazer QSOs de outro programa, exporte um ADIF nele e importe aqui.', file));
      }
    }
    // outro programa também pode ter uma tabela "qso": todo log do Papa Yankee Logger, desde a primeira versão, tem estas colunas
    const cols = (await db.select<{ name: string }[]>("SELECT name FROM pragma_table_info('qso')")).map((x) => x.name);
    if (cols.length && !['id', 'call', 'start', 'band', 'mode', 'data'].every((c) => cols.includes(c)))
      throw new Error(t('{0} não é um log do Papa Yankee Logger (é de outro programa). Para trazer QSOs de outro programa, exporte um ADIF nele e importe aqui.', file || 'zululog.db'));
    await db.execute(`CREATE TABLE IF NOT EXISTS qso (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      call TEXT NOT NULL,
      start TEXT NOT NULL,
      band TEXT NOT NULL,
      mode TEXT NOT NULL,
      data TEXT NOT NULL
    )`);
    await db.execute('CREATE INDEX IF NOT EXISTS qso_call ON qso(call)');
    await db.execute('CREATE INDEX IF NOT EXISTS qso_start ON qso(start)');
    // 0.11: lixeira (QSO apagado volta) e histórico (como estava antes de cada alteração)
    await db.execute(`CREATE TABLE IF NOT EXISTS qso_lixeira (
      qso_id INTEGER PRIMARY KEY,
      call TEXT NOT NULL,
      start TEXT NOT NULL,
      band TEXT NOT NULL,
      mode TEXT NOT NULL,
      data TEXT NOT NULL,
      apagado TEXT NOT NULL
    )`);
    await db.execute(`CREATE TABLE IF NOT EXISTS qso_hist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      qso_id INTEGER NOT NULL,
      data TEXT NOT NULL,
      quando TEXT NOT NULL
    )`);
    await db.execute('CREATE INDEX IF NOT EXISTS qso_hist_qso ON qso_hist(qso_id)');
    // gatilhos da 0.31.7 e da 0.31.8: não levavam o histórico junto
    const trgs = await db.select<{ name: string; sql: string }[]>("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name IN ('qso_vai_lixeira', 'qso_volta_lixeira')");
    for (const x of trgs) if (!x.sql.includes("'lixeira:'")) await db.execute(`DROP TRIGGER ${x.name}`);
    // número que já estava no log e na lixeira ao mesmo tempo (banco mexido por fora): cada versão vai para quem tem o
    // indicativo dela; sem como saber, fica guardada como 'duvida:número' e não aparece em ninguém
    const of = (tab: string, id: string) => `(SELECT call FROM ${tab} WHERE ${id} = qso_hist.qso_id)`;
    const call = "CASE WHEN json_valid(qso_hist.data) THEN qso_hist.data->>'$.call' END";
    await db.execute(`UPDATE qso_hist SET qso_id = CASE WHEN ${call} IS ${of('qso_lixeira', 'qso_id')} AND ${call} IS NOT ${of('qso', 'id')} THEN 'lixeira:' ELSE 'duvida:' END || qso_id
      WHERE qso_id IN (SELECT l.qso_id FROM qso_lixeira l JOIN qso q ON q.id = l.qso_id WHERE l.data <> q.data)
      AND NOT (${call} IS ${of('qso', 'id')} AND ${call} IS NOT ${of('qso_lixeira', 'qso_id')})`);
    // o histórico de quem está na lixeira fica guardado como 'lixeira:número': se o número for de outro QSO, não aparece nele
    await db.execute("UPDATE qso_hist SET qso_id = 'lixeira:' || qso_id WHERE qso_id IN (SELECT qso_id FROM qso_lixeira WHERE qso_id NOT IN (SELECT id FROM qso))");
    // apagar e guardar na lixeira num comando só: ou acontecem os dois, ou nenhum.
    // Outro QSO já na lixeira com esse número (banco mexido por fora) ganha um número negativo e continua lá
    await db.execute(`CREATE TRIGGER IF NOT EXISTS qso_vai_lixeira BEFORE DELETE ON qso BEGIN
      UPDATE qso_hist SET qso_id = 'lixeira:' || (SELECT MIN(0, MIN(qso_id)) - 1 FROM qso_lixeira)
      WHERE qso_id = 'lixeira:' || OLD.id AND EXISTS (SELECT 1 FROM qso_lixeira WHERE qso_id = OLD.id AND data <> OLD.data);
      UPDATE qso_hist SET qso_id = 'lixeira:' || OLD.id WHERE qso_id = OLD.id;
      UPDATE qso_lixeira SET qso_id = (SELECT MIN(0, MIN(qso_id)) - 1 FROM qso_lixeira) WHERE qso_id = OLD.id AND data <> OLD.data;
      INSERT OR REPLACE INTO qso_lixeira (qso_id, call, start, band, mode, data, apagado)
      VALUES (OLD.id, OLD.call, OLD.start, OLD.band, OLD.mode, OLD.data, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    END`);
    // a volta também é um comando só: marcar "voltar" põe no log e tira da lixeira.
    // Número negativo ou já usado por outro QSO: entra com número novo, sem tocar no outro
    await db.execute(`CREATE TRIGGER IF NOT EXISTS qso_volta_lixeira AFTER UPDATE OF apagado ON qso_lixeira WHEN NEW.apagado = 'voltar' BEGIN
      INSERT INTO qso (id, call, start, band, mode, data)
      SELECT CASE WHEN NEW.qso_id > 0 AND NOT EXISTS (SELECT 1 FROM qso WHERE id = NEW.qso_id) THEN NEW.qso_id END,
        NEW.call, NEW.start, NEW.band, NEW.mode, NEW.data
      WHERE NOT EXISTS (SELECT 1 FROM qso WHERE id = NEW.qso_id AND data = NEW.data);
      UPDATE qso_hist SET qso_id = (SELECT id FROM qso WHERE call = NEW.call AND data = NEW.data ORDER BY id = NEW.qso_id DESC, id DESC LIMIT 1)
      WHERE qso_id = 'lixeira:' || NEW.qso_id;
      DELETE FROM qso_lixeira WHERE qso_id = NEW.qso_id;
    END`);
    // saiu de vez da lixeira: o histórico sai junto
    await db.execute(`CREATE TRIGGER IF NOT EXISTS qso_sai_lixeira AFTER DELETE ON qso_lixeira BEGIN
      DELETE FROM qso_hist WHERE qso_id = 'lixeira:' || OLD.qso_id;
    END`);
    // alterar QSOs num comando só: a versão anterior (só se mudou algo) e o QSO novo, ou os dois ou nenhum.
    // A "vista" não guarda nada: só recebe o lote para o gatilho
    await db.execute("CREATE VIEW IF NOT EXISTS qso_grava AS SELECT '' AS lote, 0 AS hist, '' AS quando WHERE 0");
    await db.execute(`CREATE TRIGGER IF NOT EXISTS qso_grava_lote INSTEAD OF INSERT ON qso_grava BEGIN
      INSERT INTO qso_hist (qso_id, data, quando)
      SELECT q.id, q.data, NEW.quando FROM json_each(NEW.lote) v CROSS JOIN qso q ON q.id = v.value->>'$.id'
      WHERE NEW.hist = 1 AND q.data <> v.value->>'$.data';
      UPDATE qso SET call = v.value->>'$.call', start = v.value->>'$.start', band = v.value->>'$.band', mode = v.value->>'$.mode', data = v.value->>'$.data'
      FROM json_each(NEW.lote) v WHERE qso.id = v.value->>'$.id';
    END`);
    // importação num comando só: o que muda no log e o que entra, ou nada
    await db.execute("CREATE VIEW IF NOT EXISTS qso_importa AS SELECT '' AS mudam, '' AS novos, '' AS quando WHERE 0");
    await db.execute(`CREATE TRIGGER IF NOT EXISTS qso_importa_lote INSTEAD OF INSERT ON qso_importa BEGIN
      INSERT INTO qso_grava (lote, hist, quando) VALUES (NEW.mudam, 1, NEW.quando);
      INSERT INTO qso (call, start, band, mode, data)
      SELECT value->>'$.call', value->>'$.start', value->>'$.band', value->>'$.mode', value->>'$.data' FROM json_each(NEW.novos) ORDER BY key;
    END`);
    // o que passou do prazo sai sozinho
    const lim = cutoffIso();
    await db.execute('DELETE FROM qso_lixeira WHERE apagado < $1', [lim]);
    await db.execute('DELETE FROM qso_hist WHERE quando < $1', [lim]);
  }

  skipped: number[] = [];

  async all(): Promise<Qso[]> {
    const rows = await this.db.select<{ id: number; data: string }[]>('SELECT id, data FROM qso ORDER BY start');
    // a ordem do SQL é a do texto gravado: "2026-12-24 12:00", de outro programa, vinha antes de "2026-12-24T11:00:00Z" (0.43.1)
    return readRows(rows, this.skipped).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  }

  async add(q: Qso): Promise<Qso> {
    const r = await this.db.execute('INSERT INTO qso (call, start, band, mode, data) VALUES ($1, $2, $3, $4, $5)', [
      q.call, q.start, q.band, q.mode, JSON.stringify(strip(q)),
    ]);
    return { ...q, id: r.lastInsertId };
  }

  async update(q: Qso, history = true): Promise<void> {
    if (q.id === undefined) return;
    await this.updateMany([q], history);
  }

  async updateMany(qs: Qso[], history = true): Promise<void> {
    const list = qs.filter((q) => q.id !== undefined);
    if (!list.length) return;
    // o gatilho qso_grava_lote guarda a versão anterior e altera o QSO, no mesmo comando
    await this.db.execute('INSERT INTO qso_grava (lote, hist, quando) VALUES ($1, $2, $3)', [pack(list), history ? 1 : 0, nowIso()]);
  }

  async remove(id: number): Promise<void> {
    await this.removeMany([id]);
  }

  async removeMany(ids: number[]): Promise<void> {
    // o gatilho qso_vai_lixeira guarda cada um na lixeira, no mesmo comando
    await this.db.execute('DELETE FROM qso WHERE id IN (SELECT value FROM json_each($1))', [JSON.stringify(ids)]);
  }

  trashSkipped = 0;

  async trash(): Promise<TrashItem[]> {
    const rows = await this.db.select<{ qso_id: number; data: string; apagado: string }[]>(
      'SELECT qso_id, data, apagado FROM qso_lixeira ORDER BY apagado DESC, qso_id DESC',
    );
    const out = rows.flatMap((r) => {
      const qso = readQso(r.data, r.qso_id);
      return qso ? [{ qso, deletedAt: r.apagado }] : [];
    });
    this.trashSkipped = rows.length - out.length;
    return out;
  }

  async restore(id: number): Promise<Qso | undefined> {
    const [it] = await this.db.select<{ call: string; data: string }[]>('SELECT call, data FROM qso_lixeira WHERE qso_id = $1', [id]);
    if (!it || !readQso(it.data, id)) return undefined; // não dá para ler: continua na lixeira
    // o gatilho qso_volta_lixeira põe no log e tira da lixeira, no mesmo comando
    await this.db.execute("UPDATE qso_lixeira SET apagado = 'voltar' WHERE qso_id = $1", [id]);
    const [back] = await this.db.select<{ id: number; data: string }[]>(
      'SELECT id, data FROM qso WHERE call = $1 AND data = $2 ORDER BY id = $3 DESC, id DESC LIMIT 1',
      [it.call, it.data, id],
    );
    return back && readQso(back.data, back.id);
  }

  async emptyTrash(): Promise<void> {
    await this.db.execute('DELETE FROM qso_lixeira');
  }

  async history(id: number): Promise<HistItem[]> {
    const rows = await this.db.select<{ data: string; quando: string }[]>(
      'SELECT data, quando FROM qso_hist WHERE qso_id = $1 ORDER BY id DESC',
      [id],
    );
    // uma versão ilegível fica de fora, sem esconder as outras
    return rows.flatMap((r) => {
      const qso = readQso(r.data, id);
      return qso ? [{ qso, changedAt: r.quando }] : [];
    });
  }

  async backupTo(path: string): Promise<void> {
    // VACUUM INTO grava uma cópia consistente mesmo com o log aberto
    await this.db.execute(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  }

  private async size(): Promise<number> {
    const [c] = await this.db.select<{ page_count: number }[]>('PRAGMA page_count');
    const [z] = await this.db.select<{ page_size: number }[]>('PRAGMA page_size');
    return Number(c?.page_count ?? 0) * Number(z?.page_size ?? 0);
  }

  async maintain(): Promise<DbCheck> {
    const before = await this.size();
    const problems = integrityProblems(await this.db.select<Record<string, unknown>[]>('PRAGMA integrity_check(10)'));
    // arquivo com defeito não é mexido: VACUUM num banco estragado pode perder o que ainda dá para salvar
    if (problems.length) return { ok: false, problems, before, after: before };
    await this.db.execute('VACUUM');
    await this.db.execute('ANALYZE');
    return { ok: true, problems: [], before, after: await this.size() };
  }

  async addMany(qs: Qso[]): Promise<Qso[]> {
    return this.importMany([], qs);
  }

  async importMany(changed: Qso[], fresh: Qso[]): Promise<Qso[]> {
    // o gatilho qso_importa_lote grava os dois lotes no mesmo comando: se algo falhar, não entra nada
    if (changed.length || fresh.length) await this.db.execute('INSERT INTO qso_importa (mudam, novos, quando) VALUES ($1, $2, $3)', [pack(changed), pack(fresh), nowIso()]);
    return this.all();
  }
}

class BrowserStore implements LogStore {
  readonly kind = 'browser' as const;
  private key = 'zululog.qsos';
  private load(): Qso[] {
    try {
      return JSON.parse(localStorage.getItem(this.key) ?? '[]') as Qso[];
    } catch {
      return [];
    }
  }
  private save(qs: Qso[]) {
    localStorage.setItem(this.key, JSON.stringify(qs));
  }
  private nextId(qs: Qso[]) {
    // como o AUTOINCREMENT do SQLite: número de QSO na lixeira não é reaproveitado
    // nem o de um QSO apagado de vez: o histórico dele apareceria no novo
    const ids = [...qs, ...this.read<TrashItem>(this.key + '.lixeira').map((x) => x.qso), ...this.read<HistItem>(this.key + '.hist').map((x) => x.qso)].map((q) => q.id ?? 0);
    return ids.reduce((m, id) => Math.max(m, id), Number(localStorage.getItem(this.key + '.ultimo')) || 0) + 1;
  }
  /** Tudo ou nada: o log, a lixeira e o histórico ficam em chaves separadas, e a gravação pode falhar no meio (espaço). */
  private async whole<T>(fn: () => Promise<T>): Promise<T> {
    if (this.inside) return fn();
    const keys = ['', '.lixeira', '.hist', '.ultimo'].map((k) => this.key + k);
    const before = keys.map((k) => localStorage.getItem(k));
    this.inside = true;
    try {
      return await fn();
    } catch (e) {
      // primeiro abre espaço, depois devolve: o que havia antes cabia
      keys.forEach((k) => localStorage.removeItem(k));
      keys.forEach((k, i) => before[i] !== null && localStorage.setItem(k, before[i]!));
      throw e;
    } finally {
      this.inside = false;
    }
  }
  private inside = false;
  async all() {
    return this.load().sort((a, b) => a.start.localeCompare(b.start));
  }
  async add(q: Qso) {
    return this.whole(async () => {
      const qs = this.load();
      const n = { ...q, id: this.nextId(qs) };
      localStorage.setItem(this.key + '.ultimo', String(n.id));
      qs.push(n);
      this.save(qs);
      return n;
    });
  }
  private read<T>(k: string): T[] {
    try {
      return JSON.parse(localStorage.getItem(k) ?? '[]') as T[];
    } catch {
      return [];
    }
  }
  private put(k: string, v: unknown[]) {
    localStorage.setItem(k, JSON.stringify(v));
  }
  async update(q: Qso, history = true) {
    return this.whole(async () => this.change(q, history));
  }
  private change(q: Qso, history: boolean) {
    const qs = this.load();
    const old = qs.find((x) => x.id === q.id);
    if (history && old && JSON.stringify(strip(old)) !== JSON.stringify(strip(q))) {
      const h = this.read<HistItem>(this.key + '.hist');
      h.push({ qso: old, changedAt: nowIso() });
      this.put(this.key + '.hist', h);
    }
    this.save(qs.map((x) => (x.id === q.id ? q : x)));
  }
  async updateMany(list: Qso[], history = true) {
    await this.whole(async () => list.forEach((q) => this.change(q, history)));
  }
  async removeMany(ids: number[]) {
    await this.whole(async () => ids.forEach((id) => this.drop(id)));
  }
  async remove(id: number) {
    return this.whole(async () => this.drop(id));
  }
  private drop(id: number) {
    const qs = this.load();
    const q = qs.find((x) => x.id === id);
    if (q) {
      let low = 0;
      const tr = this.read<TrashItem>(this.key + '.lixeira');
      for (const x of tr) low = Math.min(low, x.qso.id ?? 0);
      for (const x of tr) if (x.qso.id === id) x.qso.id = --low;
      tr.push({ qso: q, deletedAt: nowIso() });
      this.put(this.key + '.lixeira', tr);
    }
    this.save(qs.filter((x) => x.id !== id));
  }
  async trash() {
    return this.read<TrashItem>(this.key + '.lixeira').reverse().sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }
  async restore(id: number) {
    const tr = this.read<TrashItem>(this.key + '.lixeira');
    const it = tr.find((x) => x.qso.id === id);
    if (!it) return undefined;
    const qs = this.load();
    const q = id > 0 && !qs.some((x) => x.id === id) ? it.qso : { ...it.qso, id: this.nextId(qs) };
    return this.whole(async () => {
      this.save([...qs, q]);
      this.put(this.key + '.lixeira', tr.filter((x) => x.qso.id !== id));
      return q;
    });
  }
  async emptyTrash() {
    // saiu de vez: o histórico sai junto, como no SQLite
    await this.whole(async () => {
      const log = new Set(this.load().map((q) => q.id));
      const last = this.nextId(this.load()) - 1;
      localStorage.setItem(this.key + '.ultimo', String(last));
      this.put(this.key + '.lixeira', []);
      this.put(this.key + '.hist', this.read<HistItem>(this.key + '.hist').filter((h) => log.has(h.qso.id)));
    });
  }
  async history(id: number) {
    return this.read<HistItem>(this.key + '.hist')
      .filter((h) => h.qso.id === id)
      .reverse()
      .sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  }
  async addMany(add: Qso[]) {
    return this.whole(async () => {
      const qs = this.load();
      let id = this.nextId(qs);
      for (const q of add) qs.push({ ...q, id: id++ });
      localStorage.setItem(this.key + '.ultimo', String(id - 1));
      this.save(qs);
      return this.all();
    });
  }
  async importMany(changed: Qso[], fresh: Qso[]) {
    return this.whole(async () => {
      await this.updateMany(changed);
      return this.addMany(fresh);
    });
  }
}

/** Solta o arquivo do log, mesmo que ele não tenha aberto direito (estragado): o Windows não deixa trocar arquivo em uso. */
export async function closeLogFile(): Promise<void> {
  if (!isTauri()) return;
  const { default: Database } = await import('@tauri-apps/plugin-sql');
  await Database.get(sqliteUrl(currentLogFile())).close().catch(() => undefined);
}

export async function openStore(): Promise<LogStore> {
  return isTauri() ? SqliteStore.open() : new BrowserStore();
}
