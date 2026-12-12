/**
 * Listas oficiais baixadas (POTA, SOTA, WWFF): ficam no IndexedDB (são grandes demais para o
 * localStorage) e só são lidas quando a aba do diploma abre.
 */
import { t } from './i18n';
import { isTauri } from './store';
import { REF_SOURCES, parseRefList, type RefListId } from './reflists';

const META = (id: RefListId) => 'zululog.lista.' + id;

interface Meta {
  count: number;
  date: string;
}

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('zululog-listas', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('listas');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => {
    const req = f(db.transaction('listas', mode).objectStore('listas'));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function readMeta(id: RefListId): Meta | null {
  try {
    const v = JSON.parse(localStorage.getItem(META(id)) ?? 'null');
    return v && typeof v.count === 'number' ? v : null;
  } catch {
    return null;
  }
}

class RefLists {
  meta = $state<Record<RefListId, Meta | null>>({ pota: readMeta('pota'), sota: readMeta('sota'), wwff: readMeta('wwff') });
  busy = $state<RefListId | ''>('');
  msg = $state('');
  /** muda quando uma lista entra na memória */
  version = $state(0);
  private maps = new Map<RefListId, Map<string, string>>();
  private loading = new Set<RefListId>();

  /** A lista na memória (ou nada); pede a leitura do disco na 1ª vez. */
  get(id: RefListId): Map<string, string> | undefined {
    void this.version;
    const m = this.maps.get(id);
    if (!m && this.meta[id] && !this.loading.has(id)) void this.load(id);
    return m;
  }

  private async load(id: RefListId) {
    this.loading.add(id);
    try {
      const rows = await idbDo<[string, string][] | undefined>('readonly', (s) => s.get(id));
      if (rows?.length) {
        this.maps.set(id, new Map(rows));
        this.version++;
      }
    } catch {
      /* sem IndexedDB: segue sem nomes */
    }
  }

  async download(id: RefListId) {
    const src = REF_SOURCES[id];
    this.busy = id;
    this.msg = t('Baixando a lista do {0}…', src.name);
    try {
      let text: string;
      if (isTauri()) {
        const { fetch } = await import('@tauri-apps/plugin-http');
        const r = await fetch(src.url, { headers: { 'User-Agent': 'ZuluLog' } });
        if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
        text = await r.text();
      } else {
        const r = await fetch(src.url);
        if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
        text = await r.text();
      }
      const rows = parseRefList(id, text);
      if (rows.length < 100) throw new Error(t('o arquivo baixado não parece a lista do {0}', src.name));
      await idbDo('readwrite', (s) => s.put(rows, id));
      const meta = { count: rows.length, date: new Date().toISOString().slice(0, 10) };
      localStorage.setItem(META(id), JSON.stringify(meta));
      this.meta[id] = meta;
      this.maps.set(id, new Map(rows));
      this.version++;
      this.msg = t('Lista do {0}: {1} {2}', src.name, rows.length.toLocaleString(), t(src.unit));
    } catch (e) {
      this.msg = t('Não consegui baixar a lista: ') + (e instanceof Error ? e.message : String(e));
    } finally {
      this.busy = '';
    }
  }

  async remove(id: RefListId) {
    try {
      await idbDo('readwrite', (s) => s.delete(id));
    } catch {
      /* nada */
    }
    localStorage.removeItem(META(id));
    this.meta[id] = null;
    this.maps.delete(id);
    this.version++;
  }
}

export const refLists = new RefLists();
