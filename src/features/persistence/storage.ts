/**
 * Local persistence in IndexedDB. Metadata and the (large) JSON payload live
 * in separate object stores so the save list loads instantly. Falls back to
 * an in-memory store when IndexedDB is unavailable (private mode, sandboxed
 * iframes), and reports that to the caller.
 */
export interface SaveMeta {
  name: string;
  savedAt: string;
  cityName: string;
  day: number;
  population: number;
  balance: number;
  bytes: number;
}

const DB_NAME = 'nexus';
const DB_VERSION = 1;
const META = 'meta';
const DATA = 'data';

let dbPromise: Promise<IDBDatabase> | null = null;
const memory = new Map<string, { meta: SaveMeta; json: string }>();
export let persistent = typeof indexedDB !== 'undefined';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const r = indexedDB.open(DB_NAME, DB_VERSION);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'name' });
        if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    } catch (e) {
      reject(e);
    }
  }).catch((e) => {
    persistent = false;
    dbPromise = null;
    throw e;
  });
  return dbPromise;
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>, fallback: () => T): Promise<T> {
  if (!persistent) return fallback();
  try {
    return await fn(await open());
  } catch {
    persistent = false;
    return fallback();
  }
}

export function putSave(meta: SaveMeta, json: string): Promise<void> {
  return withDb(
    async (db) => {
      const tx = db.transaction([META, DATA], 'readwrite');
      tx.objectStore(META).put(meta);
      tx.objectStore(DATA).put(json, meta.name);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error ?? new Error('Save aborted (storage quota?)'));
      });
    },
    () => {
      memory.set(meta.name, { meta, json });
    },
  );
}

export function listSaves(): Promise<SaveMeta[]> {
  return withDb(
    async (db) => {
      const all = (await req(db.transaction(META).objectStore(META).getAll())) as SaveMeta[];
      return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    },
    () => [...memory.values()].map((m) => m.meta).sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
  );
}

export function getSaveJson(name: string): Promise<string | undefined> {
  return withDb(
    async (db) => (await req(db.transaction(DATA).objectStore(DATA).get(name))) as string | undefined,
    () => memory.get(name)?.json,
  );
}

export function deleteSave(name: string): Promise<void> {
  return withDb(
    async (db) => {
      const tx = db.transaction([META, DATA], 'readwrite');
      tx.objectStore(META).delete(name);
      tx.objectStore(DATA).delete(name);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    () => {
      memory.delete(name);
    },
  );
}

/** Test hook: reset module state. */
export function _resetStorageForTests(): void {
  dbPromise = null;
  memory.clear();
  persistent = typeof indexedDB !== 'undefined';
}
