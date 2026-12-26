import { joinRoom, type MessageAction, type Room } from 'trystero';
import type { DerivedListKeys } from '../crypto/keys';
import type { WebRtcTransport } from './types';

const TRYSTERO_APP_ID = 'unlisted-p2p-v1';
const SYNC_ACTION_NAME = 'yjs-update';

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
  destroy(): void {}
}

export class TrysteroWebRtcTransport implements WebRtcTransport {
  private readonly room: Room;
  private readonly action: MessageAction<Uint8Array>;
  private readonly peers = new Set<string>();
  private readonly updateHandlers = new Set<(update: Uint8Array) => void>();
  private readonly peerJoinHandlers = new Set<(peerId: string) => void>();
  private readonly peerCountHandlers = new Set<(count: number) => void>();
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
