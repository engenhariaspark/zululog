/**
 * Onde o log fica guardado.
 * - No programa (Tauri): arquivo SQLite zululog.db na pasta de dados do app.
 * - No navegador (só para desenvolver a tela): localStorage.
 * O log inteiro também fica em memória: 100 mil QSOs cabem com folga.
 */
import type { Qso } from './types';

export interface LogStore {
  readonly kind: 'sqlite' | 'browser';
  all(): Promise<Qso[]>;
  add(q: Qso): Promise<Qso>;
  update(q: Qso): Promise<void>;
  remove(id: number): Promise<void>;
  addMany(qs: Qso[]): Promise<Qso[]>;
  /** Copia o banco inteiro para um arquivo novo (só no SQLite). */
  backupTo?(path: string): Promise<void>;
}

export const isTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

function strip(q: Qso): Omit<Qso, 'id'> {
  const { id: _id, ...rest } = q;
  return rest;
}

class SqliteStore implements LogStore {
  readonly kind = 'sqlite' as const;
  // tipo do plugin carregado sob demanda, para a tela abrir também fora do Tauri
  constructor(private db: { execute: (q: string, b?: unknown[]) => Promise<{ lastInsertId?: number }>; select: <T>(q: string, b?: unknown[]) => Promise<T> }) {}

  static async open(): Promise<SqliteStore> {
    const { default: Database } = await import('@tauri-apps/plugin-sql');
    const db = await Database.load('sqlite:zululog.db');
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
    return new SqliteStore(db as never);
  }

  async all(): Promise<Qso[]> {
    const rows = await this.db.select<{ id: number; data: string }[]>('SELECT id, data FROM qso ORDER BY start');
    return rows.map((r) => ({ ...(JSON.parse(r.data) as Qso), id: r.id }));
  }

  async add(q: Qso): Promise<Qso> {
    const r = await this.db.execute('INSERT INTO qso (call, start, band, mode, data) VALUES ($1, $2, $3, $4, $5)', [
      q.call, q.start, q.band, q.mode, JSON.stringify(strip(q)),
    ]);
    return { ...q, id: r.lastInsertId };
  }

  async update(q: Qso): Promise<void> {
    if (q.id === undefined) return;
    await this.db.execute('UPDATE qso SET call = $1, start = $2, band = $3, mode = $4, data = $5 WHERE id = $6', [
      q.call, q.start, q.band, q.mode, JSON.stringify(strip(q)), q.id,
    ]);
  }

  async remove(id: number): Promise<void> {
    await this.db.execute('DELETE FROM qso WHERE id = $1', [id]);
  }

  async backupTo(path: string): Promise<void> {
    // VACUUM INTO grava uma cópia consistente mesmo com o log aberto
    await this.db.execute(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  }

  async addMany(qs: Qso[]): Promise<Qso[]> {
    // várias linhas por comando: rápido sem precisar de transação
    const CHUNK = 200;
    for (let i = 0; i < qs.length; i += CHUNK) {
      const part = qs.slice(i, i + CHUNK);
      const binds: unknown[] = [];
      const values = part.map((q, j) => {
        binds.push(q.call, q.start, q.band, q.mode, JSON.stringify(strip(q)));
        const b = j * 5;
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
      });
      await this.db.execute(`INSERT INTO qso (call, start, band, mode, data) VALUES ${values.join(', ')}`, binds);
    }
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
    return qs.reduce((m, q) => Math.max(m, q.id ?? 0), 0) + 1;
  }
  async all() {
    return this.load().sort((a, b) => a.start.localeCompare(b.start));
  }
  async add(q: Qso) {
    const qs = this.load();
    const n = { ...q, id: this.nextId(qs) };
    qs.push(n);
    this.save(qs);
    return n;
  }
  async update(q: Qso) {
    this.save(this.load().map((x) => (x.id === q.id ? q : x)));
  }
  async remove(id: number) {
    this.save(this.load().filter((x) => x.id !== id));
  }
  async addMany(add: Qso[]) {
    const qs = this.load();
    let id = this.nextId(qs);
    for (const q of add) qs.push({ ...q, id: id++ });
    this.save(qs);
    return this.all();
  }
}

export async function openStore(): Promise<LogStore> {
  return isTauri() ? SqliteStore.open() : new BrowserStore();
}
