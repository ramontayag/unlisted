import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ListDoc } from '../../crdt/listDoc';
import { MAX_PHOTO_BYTES, processPhotoFile } from '../../media/processPhoto';
import { describeRemoteChanges } from '../../notifications/notify';
import {
  deletePhotoBlobsForList,
  getPhotoBlob,
  getPhotoIdsForList,
  savePhotoBlob,
  type PhotoBlobStore,
  type StoredPhotoBlob,
} from '../../storage/photoStore';
import { PhotoSyncManager } from '../photoSync';
import type { PhotoBlobPayload, WebRtcTransport } from '../types';

class InMemoryPhotoStore implements PhotoBlobStore {
  readonly records = new Map<string, StoredPhotoBlob>();

  async savePhotoBlob(record: StoredPhotoBlob): Promise<void> {
    this.records.set(record.id, record);
  }

  async getPhotoBlob(id: string): Promise<StoredPhotoBlob | undefined> {
    return this.records.get(id);
  }

  async getPhotoIdsForList(listId: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const record of this.records.values()) {
      if (record.listId === listId) ids.add(record.id);
    }
    return ids;
  }

  async deletePhotoBlob(id: string): Promise<void> {
    this.records.delete(id);
  }

  async deletePhotoBlobsForList(listId: string): Promise<void> {
    for (const [id, record] of this.records.entries()) {
      if (record.listId === listId) this.records.delete(id);
    }
  }
}

class MockWebRtcPeer implements WebRtcTransport {
  readonly peerId: string;
  private remote: MockWebRtcPeer | null = null;
  private readonly updateHandlers = new Set<(u: Uint8Array) => void>();
  private readonly peerJoinHandlers = new Set<(peerId: string) => void>();
  private readonly peerCountHandlers = new Set<(count: number) => void>();
  private readonly photoReqHandlers = new Set<(ids: string[], peerId: string) => void>();
  private readonly photoBlobHandlers = new Set<
    (payload: PhotoBlobPayload, peerId: string) => void
  >();

  constructor(peerId: string) {
    this.peerId = peerId;
  }

  connectTo(other: MockWebRtcPeer): void {
    this.remote = other;
    other.remote = this;
    for (const h of this.peerCountHandlers) h(1);
    for (const h of other.peerCountHandlers) h(1);
    for (const h of this.peerJoinHandlers) h(other.peerId);
    for (const h of other.peerJoinHandlers) h(this.peerId);
  }

  disconnect(): void {
    const other = this.remote;
    this.remote = null;
    for (const h of this.peerCountHandlers) h(0);
    if (other) {
      other.remote = null;
      for (const h of other.peerCountHandlers) h(0);
    }
  }

  broadcast(update: Uint8Array): void {
    if (!this.remote) return;
    for (const h of this.remote.updateHandlers) h(update);
  }

  onUpdate(handler: (update: Uint8Array) => void): () => void {
    this.updateHandlers.add(handler);
    return () => this.updateHandlers.delete(handler);
  }

  onPeerJoin(handler: (peerId: string) => void): () => void {
    this.peerJoinHandlers.add(handler);
    return () => this.peerJoinHandlers.delete(handler);
  }

  onPeerCountChange(handler: (count: number) => void): () => void {
    this.peerCountHandlers.add(handler);
    return () => this.peerCountHandlers.delete(handler);
  }

  getPeerCount(): number {
    return this.remote ? 1 : 0;
  }

  requestPhotos(photoIds: string[]): void {
    if (!this.remote) return;
    for (const h of this.remote.photoReqHandlers) h(photoIds, this.peerId);
  }

  onPhotoRequest(handler: (photoIds: string[], peerId: string) => void): () => void {
    this.photoReqHandlers.add(handler);
    return () => this.photoReqHandlers.delete(handler);
  }

  sendPhotoBlob(payload: PhotoBlobPayload): void {
    if (!this.remote) return;
    for (const h of this.remote.photoBlobHandlers) h(payload, this.peerId);
  }

  onPhotoBlob(
    handler: (payload: PhotoBlobPayload, peerId: string) => void,
  ): () => void {
    this.photoBlobHandlers.add(handler);
    return () => this.photoBlobHandlers.delete(handler);
  }

  destroy(): void {
    this.disconnect();
  }
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

describe('P2P photo support', () => {
  it('stores only lightweight photo metadata in Y.Doc, cascades task deletion, and supports undo', () => {
    const listDoc = new ListDoc();
    const task = listDoc.addTask('Buy oat milk', 'task-1', {
      author: 'Maya',
      deviceId: 'dev-a',
    });

    const photo = listDoc.addPhoto(task.id, {
      id: 'photo-1',
      mimeType: 'image/jpeg',
      width: 1200,
      height: 900,
      size: 145_000,
      author: 'Maya',
      deviceId: 'dev-a',
    });

    expect(photo).not.toBeNull();
    expect(listDoc.getPhotosForTask(task.id)).toHaveLength(1);

    // Y.Doc snapshot stays tiny (metadata only, no image bytes)
    const encoded = Y.encodeStateAsUpdate(listDoc.doc);
    expect(encoded.byteLength).toBeLessThan(2048);

    // Deleting the task removes its photos, and undo restores both
    listDoc.deleteTask(task.id);
    expect(listDoc.getTasks()).toHaveLength(0);
    expect(listDoc.getPhotos()).toHaveLength(0);

    listDoc.undo();
    expect(listDoc.getTasks()).toHaveLength(1);
    expect(listDoc.getPhotosForTask(task.id)).toHaveLength(1);

    listDoc.destroy();
  });

  it('persists and cleans up photo blobs in IndexedDB by listId', async () => {
    const listId = `list-${crypto.randomUUID()}`;
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    await savePhotoBlob({
      id: 'idb-photo-1',
      listId,
      mimeType: 'image/jpeg',
      data: bytes.buffer,
      createdAt: Date.now(),
    });

    const ids = await getPhotoIdsForList(listId);
    expect(ids.has('idb-photo-1')).toBe(true);

    const stored = await getPhotoBlob('idb-photo-1');
    expect(stored?.mimeType).toBe('image/jpeg');
    expect(new Uint8Array(stored!.data)).toEqual(bytes);

    await deletePhotoBlobsForList(listId);
    expect(await getPhotoBlob('idb-photo-1')).toBeUndefined();
  });

  it('syncs photo blobs directly when peers are online at the same time and catches up on reconnect', async () => {
    const listId = 'shared-list-1';
    const docA = new ListDoc();
    const docB = new ListDoc();
    const storeA = new InMemoryPhotoStore();
    const storeB = new InMemoryPhotoStore();
    const rtcA = new MockWebRtcPeer('peer-a');
    const rtcB = new MockWebRtcPeer('peer-b');

    const syncA = new PhotoSyncManager(listId, docA, rtcA, storeA);
    const syncB = new PhotoSyncManager(listId, docB, rtcB, storeB);
    await flushMicrotasks();

    // 1. Peer A adds a task + photo while Peer B is OFFLINE
    const task = docA.addTask('Check paint swatch', 'task-1', {
      author: 'Maya',
      deviceId: 'dev-a',
    });
    const photoBytes = new Uint8Array([255, 216, 255, 224, 42, 99]);
    await syncA.saveAndBroadcastPhoto('photo-offline', 'image/jpeg', photoBytes);
    docA.addPhoto(task.id, {
      id: 'photo-offline',
      mimeType: 'image/jpeg',
      width: 800,
      height: 600,
      size: photoBytes.byteLength,
      author: 'Maya',
      deviceId: 'dev-a',
    });

    // Simulate async CRDT metadata arriving at Peer B (e.g., via Nostr) while A is offline
    Y.applyUpdate(docB.doc, Y.encodeStateAsUpdate(docA.doc), 'nostr');
    expect(docB.getPhotos()).toHaveLength(1);
    expect(syncB.getState().availableIds.has('photo-offline')).toBe(false);

    // 2. Both peers come online at the same time -> Peer B requests and receives the blob over WebRTC
    rtcA.connectTo(rtcB);
    await flushMicrotasks();

    expect(syncB.getState().availableIds.has('photo-offline')).toBe(true);
    expect(syncB.getState().syncingIds.size).toBe(0);
    const syncedBlob = await storeB.getPhotoBlob('photo-offline');
    expect(syncedBlob).toBeDefined();
    expect(new Uint8Array(syncedBlob!.data)).toEqual(photoBytes);

    // 3. Peer A attaches a second photo while both are ALREADY online -> pushed immediately
    const liveBytes = new Uint8Array([137, 80, 78, 71, 13, 10]);
    await syncA.saveAndBroadcastPhoto('photo-live', 'image/png', liveBytes);
    docA.addPhoto(task.id, {
      id: 'photo-live',
      mimeType: 'image/png',
      width: 640,
      height: 480,
      size: liveBytes.byteLength,
      author: 'Maya',
      deviceId: 'dev-a',
    });
    await flushMicrotasks();

    expect(syncB.getState().availableIds.has('photo-live')).toBe(true);
    const liveBlob = await storeB.getPhotoBlob('photo-live');
    expect(new Uint8Array(liveBlob!.data)).toEqual(liveBytes);

    syncA.destroy();
    syncB.destroy();
    docA.destroy();
    docB.destroy();
  });

  it('validates image files in processPhotoFile', async () => {
    const textFile = new Blob(['hello'], { type: 'text/plain' });
    const bad = await processPhotoFile(textFile);
    expect(bad.ok).toBe(false);

    const validImage = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' });
    const ok = await processPhotoFile(validImage);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.photo.mimeType).toBe('image/png');
      expect(ok.photo.size).toBe(4);
    }

    const huge = new Blob([new Uint8Array(MAX_PHOTO_BYTES + 1)], { type: 'image/jpeg' });
    const tooBig = await processPhotoFile(huge);
    expect(tooBig.ok).toBe(false);
  });

  it('describes remote photo additions in notifications', () => {
    const prev = {
      title: 'Groceries',
      sections: [],
      tasks: [
        {
          id: 't1',
          title: 'Oat milk',
          completed: false,
          sectionId: null,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      comments: [],
      photos: [],
    };
    const next = {
      ...prev,
      photos: [
        {
          id: 'p1',
          taskId: 't1',
          mimeType: 'image/jpeg',
          width: 400,
          height: 300,
          size: 1000,
          author: 'Sam',
          deviceId: 'dev-b',
          createdAt: 2,
        },
      ],
    };

    const summary = describeRemoteChanges(prev, next, 'dev-a', 'list-1');
    expect(summary).toEqual({
      title: 'Sam added a photo',
      body: 'Oat milk',
      tag: 'unlisted-list-1',
    });
  });
});
