import { joinRoom, type MessageAction, type Room } from 'trystero';
import type { DerivedListKeys } from '../crypto/keys';
import { MAX_PHOTO_BYTES } from '../media/processPhoto';
import type { PhotoBlobPayload, WebRtcTransport } from './types';

const TRYSTERO_APP_ID = 'unlisted-p2p-v1';
const SYNC_ACTION_NAME = 'yjs-update';
const PHOTO_REQ_ACTION_NAME = 'photo-req';
const PHOTO_BLOB_ACTION_NAME = 'photo-blob';

function toUint8Array(payload: unknown): Uint8Array | null {
  if (payload instanceof Uint8Array) return payload;
  if (payload instanceof ArrayBuffer) return new Uint8Array(payload);
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  return null;
}

export class NoopWebRtcTransport implements WebRtcTransport {
  broadcast(): void {}
  onUpdate(): () => void {
    return () => {};
  }
  onPeerJoin(): () => void {
    return () => {};
  }
  onPeerCountChange(): () => void {
    return () => {};
  }
  getPeerCount(): number {
    return 0;
  }
  requestPhotos(): void {}
  onPhotoRequest(): () => void {
    return () => {};
  }
  sendPhotoBlob(): void {}
  onPhotoBlob(): () => void {
    return () => {};
  }
  destroy(): void {}
}

export class TrysteroWebRtcTransport implements WebRtcTransport {
  private readonly room: Room;
  private readonly action: MessageAction<Uint8Array>;
  private readonly photoReqAction: MessageAction<{ photoIds: string[] }>;
  private readonly photoBlobAction: MessageAction<Uint8Array>;
  private readonly peers = new Set<string>();
  private readonly updateHandlers = new Set<(update: Uint8Array) => void>();
  private readonly peerJoinHandlers = new Set<(peerId: string) => void>();
  private readonly peerCountHandlers = new Set<(count: number) => void>();
  private readonly photoRequestHandlers = new Set<
    (photoIds: string[], peerId: string) => void
  >();
  private readonly photoBlobHandlers = new Set<
    (payload: PhotoBlobPayload, peerId: string) => void
  >();
  private readonly unsubscribes: Array<() => void> = [];
  private destroyed = false;

  constructor(keys: DerivedListKeys) {
    this.room = joinRoom(
      {
        appId: TRYSTERO_APP_ID,
        password: keys.webrtcPassword,
        identity: 'none',
        relayConfig: {
          warnOnRelayFailure: false,
        },
      },
      keys.webrtcRoomId,
    );

    this.action = this.room.makeAction<Uint8Array>(SYNC_ACTION_NAME);
    this.photoReqAction = this.room.makeAction<{ photoIds: string[] }>(
      PHOTO_REQ_ACTION_NAME,
    );
    this.photoBlobAction = this.room.makeAction<Uint8Array>(PHOTO_BLOB_ACTION_NAME);

    this.unsubscribes.push(
      this.action.onMessage((data) => {
        if (this.destroyed) return;
        const bytes = toUint8Array(data);
        if (!bytes) return;
        for (const handler of this.updateHandlers) {
          handler(bytes);
        }
      }),
    );

    this.unsubscribes.push(
      this.photoReqAction.onMessage((data, ctx) => {
        if (this.destroyed) return;
        if (!data || !Array.isArray(data.photoIds)) return;
        const validIds = data.photoIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128,
        );
        if (validIds.length === 0) return;
        for (const handler of this.photoRequestHandlers) {
          handler(validIds, ctx.peerId);
        }
      }),
    );

    this.unsubscribes.push(
      this.photoBlobAction.onMessage((data, ctx) => {
        if (this.destroyed) return;
        const bytes = toUint8Array(data);
        if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES) return;
        const meta = ctx.metadata;
        if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return;
        const photoId = meta.photoId;
        const mimeType = meta.mimeType;
        if (
          typeof photoId !== 'string' ||
          photoId.length === 0 ||
          photoId.length > 128 ||
          typeof mimeType !== 'string' ||
          !mimeType.startsWith('image/')
        ) {
          return;
        }
        const payload: PhotoBlobPayload = { photoId, mimeType, bytes };
        for (const handler of this.photoBlobHandlers) {
          handler(payload, ctx.peerId);
        }
      }),
    );

    this.unsubscribes.push(
      this.room.onPeerJoin(({ peerId }) => {
        if (this.destroyed) return;
        if (!this.peers.has(peerId)) {
          this.peers.add(peerId);
          this.emitPeerCount();
        }
        for (const handler of this.peerJoinHandlers) {
          handler(peerId);
        }
      }),
    );

    this.unsubscribes.push(
      this.room.onPeerLeave(({ peerId }) => {
        if (this.destroyed) return;
        if (this.peers.delete(peerId)) {
          this.emitPeerCount();
        }
      }),
    );

    this.unsubscribes.push(
      this.room.onError(() => {
        // Signaling or room errors must fail quietly while local editing continues
      }),
    );
  }

  private emitPeerCount(): void {
    const count = this.peers.size;
    for (const handler of this.peerCountHandlers) {
      handler(count);
    }
  }

  broadcast(update: Uint8Array, targetPeerId?: string): void {
    if (this.destroyed) return;
    if (this.peers.size === 0) return;
    const options = targetPeerId ? { target: targetPeerId } : undefined;
    void this.action.send(update, options).catch(() => {
      // Ignore send errors if a peer disconnects mid-flight
    });
  }

  onUpdate(handler: (update: Uint8Array) => void): () => void {
    this.updateHandlers.add(handler);
    return () => {
      this.updateHandlers.delete(handler);
    };
  }

  onPeerJoin(handler: (peerId: string) => void): () => void {
    this.peerJoinHandlers.add(handler);
    return () => {
      this.peerJoinHandlers.delete(handler);
    };
  }

  onPeerCountChange(handler: (count: number) => void): () => void {
    this.peerCountHandlers.add(handler);
    return () => {
      this.peerCountHandlers.delete(handler);
    };
  }

  getPeerCount(): number {
    return this.peers.size;
  }

  requestPhotos(photoIds: string[], targetPeerId?: string): void {
    if (this.destroyed) return;
    if (this.peers.size === 0 || photoIds.length === 0) return;
    const options = targetPeerId ? { target: targetPeerId } : undefined;
    void this.photoReqAction.send({ photoIds }, options).catch(() => {
      // Ignore send errors if a peer disconnects mid-flight
    });
  }

  onPhotoRequest(handler: (photoIds: string[], peerId: string) => void): () => void {
    this.photoRequestHandlers.add(handler);
    return () => {
      this.photoRequestHandlers.delete(handler);
    };
  }

  sendPhotoBlob(payload: PhotoBlobPayload, targetPeerId?: string): void {
    if (this.destroyed) return;
    if (this.peers.size === 0) return;
    const options = {
      ...(targetPeerId ? { target: targetPeerId } : {}),
      metadata: {
        photoId: payload.photoId,
        mimeType: payload.mimeType,
      },
    };
    void this.photoBlobAction.send(payload.bytes, options).catch(() => {
      // Ignore send errors if a peer disconnects mid-flight
    });
  }

  onPhotoBlob(
    handler: (payload: PhotoBlobPayload, peerId: string) => void,
  ): () => void {
    this.photoBlobHandlers.add(handler);
    return () => {
      this.photoBlobHandlers.delete(handler);
    };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const unsub of this.unsubscribes) {
      unsub();
    }
    this.unsubscribes.length = 0;
    this.peers.clear();
    this.updateHandlers.clear();
    this.peerJoinHandlers.clear();
    this.peerCountHandlers.clear();
    this.photoRequestHandlers.clear();
    this.photoBlobHandlers.clear();
    void this.room.leave().catch(() => {});
  }
}

export function createWebRtcTransport(keys: DerivedListKeys): WebRtcTransport {
  if (typeof RTCPeerConnection === 'undefined') {
    return new NoopWebRtcTransport();
  }
  try {
    return new TrysteroWebRtcTransport(keys);
  } catch {
    return new NoopWebRtcTransport();
  }
}
