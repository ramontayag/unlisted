export interface StoredPhotoBlob {
  id: string;
  listId: string;
  mimeType: string;
  data: ArrayBuffer;
  createdAt: number;
}

export interface PhotoBlobStore {
  savePhotoBlob(record: StoredPhotoBlob): Promise<void>;
  getPhotoBlob(id: string): Promise<StoredPhotoBlob | undefined>;
  getPhotoIdsForList(listId: string): Promise<Set<string>>;
  deletePhotoBlob(id: string): Promise<void>;
  deletePhotoBlobsForList(listId: string): Promise<void>;
}

const DB_NAME = 'unlisted-photos-v1';
const DB_VERSION = 1;
const STORE_NAME = 'photos';
const LIST_ID_INDEX = 'by_listId';

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(LIST_ID_INDEX, 'listId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open photo store DB'));
  });
}

function runTx<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openPhotoDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () =>
          reject(req.error ?? new Error('IndexedDB photo request failed'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB photo transaction failed'));
        };
      }),
  );
}

export async function savePhotoBlob(record: StoredPhotoBlob): Promise<void> {
  await runTx<IDBValidKey>('readwrite', (store) => store.put(record));
}

export async function getPhotoBlob(id: string): Promise<StoredPhotoBlob | undefined> {
  return runTx<StoredPhotoBlob | undefined>('readonly', (store) => store.get(id));
}

export async function getPhotoIdsForList(listId: string): Promise<Set<string>> {
  const keys = await runTx<IDBValidKey[]>('readonly', (store) =>
    store.index(LIST_ID_INDEX).getAllKeys(IDBKeyRange.only(listId)),
  );
  const ids = new Set<string>();
  for (const key of keys) {
    if (typeof key === 'string') {
      ids.add(key);
    }
  }
  return ids;
}

export async function deletePhotoBlob(id: string): Promise<void> {
  await runTx<undefined>('readwrite', (store) => store.delete(id));
}

export async function deletePhotoBlobsForList(listId: string): Promise<void> {
  const db = await openPhotoDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index(LIST_ID_INDEX);
    const req = index.getAllKeys(IDBKeyRange.only(listId));
    req.onsuccess = () => {
      for (const key of req.result) {
        store.delete(key);
      }
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to list photo keys'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete list photos'));
    };
  });
}

export const indexedDbPhotoStore: PhotoBlobStore = {
  savePhotoBlob,
  getPhotoBlob,
  getPhotoIdsForList,
  deletePhotoBlob,
  deletePhotoBlobsForList,
};
