export type StoragePersistenceStatus = 'persisted' | 'not-persisted' | 'unsupported';

export async function requestStoragePersistence(): Promise<StoragePersistenceStatus> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.storage ||
    typeof navigator.storage.persist !== 'function'
  ) {
    return 'unsupported';
  }
  try {
    const granted = await navigator.storage.persist();
    return granted ? 'persisted' : 'not-persisted';
  } catch {
    return 'not-persisted';
  }
}
