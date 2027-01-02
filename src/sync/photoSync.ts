import type { ListDoc } from '../crdt/listDoc';
import { MAX_PHOTO_BYTES } from '../media/processPhoto';
import {
  indexedDbPhotoStore,
  type PhotoBlobStore,
  type StoredPhotoBlob,
} from '../storage/photoStore';
import type { PhotoBlobPayload, WebRtcTransport } from './types';

export interface PhotoSyncState {
  availableIds: ReadonlySet<string>;
  syncingIds: ReadonlySet<string>;
}

const MAX_REQUEST_BATCH = 32;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export class PhotoSyncManager {
  private readonly listId: string;
  private readonly listDoc: ListDoc;
  private readonly webrtc: WebRtcTransport;
  private readonly store: PhotoBlobStore;
  private readonly availableIds = new Set<string>();
  private readonly syncingIds = new Set<string>();
  private readonly listeners = new Set<(state: PhotoSyncState) => void>();
  private readonly cleanups: Array<() => void> = [];
  private hydrated = false;
  private destroyed = false;

  constructor(
    listId: string,
    listDoc: ListDoc,
    webrtc: WebRtcTransport,
    store: PhotoBlobStore = indexedDbPhotoStore,
  ) {
    this.listId = listId;
    this.listDoc = listDoc;
    this.webrtc = webrtc;
    this.store = store;

    const handleDocUpdate = () => {
      if (this.destroyed || !this.hydrated) return;
      this.requestMissingPhotos();
    };
    this.listDoc.doc.on('update', handleDocUpdate);
    this.cleanups.push(() => this.listDoc.doc.off('update', handleDocUpdate));

    this.cleanups.push(
      this.webrtc.onPeerJoin((peerId) => {
        if (this.destroyed || !this.hydrated) return;
        this.requestMissingPhotos(peerId, true);
      }),
    );

    this.cleanups.push(
      this.webrtc.onPeerCountChange((count) => {
        if (this.destroyed) return;
        if (count === 0 && this.syncingIds.size > 0) {
          this.syncingIds.clear();
          this.emitChange();
        }
      }),
    );

    if (this.webrtc.onPhotoRequest) {
      this.cleanups.push(
        this.webrtc.onPhotoRequest((photoIds, peerId) => {
          if (this.destroyed) return;
          void this.handlePhotoRequest(photoIds, peerId);
        }),
      );
    }

    if (this.webrtc.onPhotoBlob) {
      this.cleanups.push(
        this.webrtc.onPhotoBlob((payload) => {
          if (this.destroyed) return;
          void this.handleIncomingPhotoBlob(payload);
        }),
      );
    }

    void this.hydrate();
  }

  private async hydrate(): Promise<void> {
    try {
      const localIds = await this.store.getPhotoIdsForList(this.listId);
      if (this.destroyed) return;
      for (const id of localIds) {
        this.availableIds.add(id);
      }
      this.hydrated = true;
      this.emitChange();
      this.requestMissingPhotos(undefined, true);
    } catch {
      if (this.destroyed) return;
      this.hydrated = true;
      this.emitChange();
    }
  }

  private emitChange(): void {
    const state: PhotoSyncState = {
      availableIds: new Set(this.availableIds),
      syncingIds: new Set(this.syncingIds),
    };
    for (const listener of this.listeners) {
      listener(state);
    }
  }

  getState(): PhotoSyncState {
    return {
      availableIds: new Set(this.availableIds),
      syncingIds: new Set(this.syncingIds),
    };
  }

  onChange(listener: (state: PhotoSyncState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  requestMissingPhotos(targetPeerId?: string, includeAlreadySyncing = false): void {
    if (this.destroyed || !this.webrtc.requestPhotos) return;
    if (!targetPeerId && this.webrtc.getPeerCount() === 0) return;

    const missing: string[] = [];
    for (const photo of this.listDoc.getPhotos()) {
      if (this.availableIds.has(photo.id)) continue;
      if (!includeAlreadySyncing && this.syncingIds.has(photo.id)) continue;
      missing.push(photo.id);
      if (missing.length >= MAX_REQUEST_BATCH) break;
    }

    if (missing.length === 0) return;

    let addedSyncing = false;
    for (const id of missing) {
      if (!this.syncingIds.has(id)) {
        this.syncingIds.add(id);
        addedSyncing = true;
      }
    }
    if (addedSyncing) {
      this.emitChange();
    }

    try {
      this.webrtc.requestPhotos(missing, targetPeerId);
    } catch {
      // Transport errors must not crash local editing
    }
  }

  async saveAndBroadcastPhoto(
    photoId: string,
    mimeType: string,
    bytes: Uint8Array,
  ): Promise<void> {
    if (this.destroyed) return;
    const record: StoredPhotoBlob = {
      id: photoId,
      listId: this.listId,
      mimeType,
      data: toArrayBuffer(bytes),
      createdAt: Date.now(),
    };
    await this.store.savePhotoBlob(record);
    if (this.destroyed) return;

    this.availableIds.add(photoId);
    this.syncingIds.delete(photoId);
    this.emitChange();

    if (this.webrtc.sendPhotoBlob && this.webrtc.getPeerCount() > 0) {
      try {
        this.webrtc.sendPhotoBlob({ photoId, mimeType, bytes });
      } catch {
        // Ignore transient peer send errors
      }
    }
  }

  async getBlobRecord(photoId: string): Promise<StoredPhotoBlob | undefined> {
    return this.store.getPhotoBlob(photoId);
  }

  private async handlePhotoRequest(photoIds: string[], peerId: string): Promise<void> {
    if (this.destroyed || !this.webrtc.sendPhotoBlob) return;
    const uniqueIds = Array.from(new Set(photoIds)).slice(0, MAX_REQUEST_BATCH);
    for (const photoId of uniqueIds) {
      if (this.destroyed) return;
      try {
        const record = await this.store.getPhotoBlob(photoId);
        if (this.destroyed || !record || record.listId !== this.listId) continue;
        this.webrtc.sendPhotoBlob(
          {
            photoId: record.id,
            mimeType: record.mimeType,
            bytes: new Uint8Array(record.data),
          },
          peerId,
        );
      } catch {
        // Skip unreadable entries
      }
    }
  }

  private async handleIncomingPhotoBlob(payload: PhotoBlobPayload): Promise<void> {
    if (this.destroyed) return;
    if (
      payload.bytes.byteLength === 0 ||
      payload.bytes.byteLength > MAX_PHOTO_BYTES ||
      !payload.mimeType.startsWith('image/')
    ) {
      return;
    }
    if (this.availableIds.has(payload.photoId)) {
      if (this.syncingIds.delete(payload.photoId)) {
        this.emitChange();
      }
      return;
    }

    try {
      await this.store.savePhotoBlob({
        id: payload.photoId,
        listId: this.listId,
        mimeType: payload.mimeType,
        data: toArrayBuffer(payload.bytes),
        createdAt: Date.now(),
      });
      if (this.destroyed) return;
      this.availableIds.add(payload.photoId);
      this.syncingIds.delete(payload.photoId);
      this.emitChange();
    } catch {
      // Ignore storage write errors
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.listeners.clear();
    this.availableIds.clear();
    this.syncingIds.clear();
  }
}
