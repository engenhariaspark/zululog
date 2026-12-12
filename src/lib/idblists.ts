/** Listas grandes baixadas (POTA, SOTA, WWFF, atividade do LoTW): ficam no IndexedDB, não no localStorage. */

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('zululog-listas', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('listas');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const req = f(db.transaction('listas', mode).objectStore('listas'));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

export const listGet = <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key));
export const listPut = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key));
export const listDelete = (key: string) => run('readwrite', (s) => s.delete(key));
