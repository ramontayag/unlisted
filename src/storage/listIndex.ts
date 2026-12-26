export interface ListIndexEntry {
  id: string;
  title: string;
  secret: string;
  lastOpenedAt: number;
}

const DB_NAME = 'unlisted-index-v1';
const DB_VERSION = 1;
const STORE_NAME = 'lists';
const LAST_OPENED_INDEX = 'by_lastOpenedAt';

function openIndexDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(LAST_OPENED_INDEX, 'lastOpenedAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open list index DB'));
  });
}

function runTx<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openIndexDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB transaction failed'));
        };
      }),
  );
}

export async function getAllLists(): Promise<ListIndexEntry[]> {
  const entries = await runTx<ListIndexEntry[]>('readonly', (store) => store.getAll());
  return entries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

export async function getListById(id: string): Promise<ListIndexEntry | undefined> {
  return runTx<ListIndexEntry | undefined>('readonly', (store) => store.get(id));
}

export async function getMostRecentList(): Promise<ListIndexEntry | undefined> {
  const lists = await getAllLists();
  return lists[0];
}

export async function upsertList(entry: ListIndexEntry): Promise<void> {
  await runTx<IDBValidKey>('readwrite', (store) => store.put(entry));
}

export async function updateListTitle(id: string, title: string): Promise<void> {
  const existing = await getListById(id);
  if (!existing || existing.title === title) return;
  await upsertList({ ...existing, title });
}

export async function deleteListEntry(id: string): Promise<void> {
  await runTx<undefined>('readwrite', (store) => store.delete(id));
}
