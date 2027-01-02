import * as Y from 'yjs';
import type { NostrSnapshotMeta, NostrTransport, WebRtcTransport } from './types';

export interface SyncBridgeOptions {
  /** Debounce delay before publishing merged state to Nostr relays. Defaults to 1500ms. */
  nostrDebounceMs?: number;
  /** Persistent device identifier used to detect unpushed local edits on relay ready. */
  deviceId?: string;
}

export class SyncBridge {
  private readonly doc: Y.Doc;
  private readonly webrtc: WebRtcTransport;
  private readonly nostr: NostrTransport;
  private readonly nostrDebounceMs: number;
  private readonly deviceId?: string;
  private readonly ownRelayDoc = new Y.Doc();
  private readonly cleanups: Array<() => void> = [];
  private nostrTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  constructor(
    doc: Y.Doc,
    webrtc: WebRtcTransport,
    nostr: NostrTransport,
    options: SyncBridgeOptions = {},
  ) {
    this.doc = doc;
    this.webrtc = webrtc;
    this.nostr = nostr;
    this.nostrDebounceMs = options.nostrDebounceMs ?? 1500;
    this.deviceId = options.deviceId;

    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (this.destroyed) return;
      if (origin === null || origin instanceof Y.UndoManager) {
        // Local edit (including local undo/redo) -> send to both transports
        this.safeBroadcast(update);
        this.scheduleNostrPublish();
      } else if (origin === 'webrtc') {
        // Incoming WebRTC update -> bridge to Nostr only
        this.scheduleNostrPublish();
      } else if (origin === 'nostr') {
        // Incoming Nostr update -> bridge to WebRTC only
        this.safeBroadcast(update);
      }
      // Any other origin (e.g., y-indexeddb hydration) is ignored.
    };

    this.doc.on('update', handleDocUpdate);
    this.cleanups.push(() => this.doc.off('update', handleDocUpdate));

    this.cleanups.push(
      this.webrtc.onUpdate((update) => {
        if (this.destroyed) return;
        Y.applyUpdate(this.doc, update, 'webrtc');
      }),
    );

    this.cleanups.push(
      this.nostr.onSnapshot((update: Uint8Array, meta: NostrSnapshotMeta) => {
        if (this.destroyed) return;
        if (this.deviceId && meta.deviceId === this.deviceId) {
          Y.applyUpdate(this.ownRelayDoc, update);
        }
        Y.applyUpdate(this.doc, update, 'nostr');
      }),
    );

    this.cleanups.push(
      this.webrtc.onPeerJoin((peerId) => {
        if (this.destroyed) return;
        const state = Y.encodeStateAsUpdate(this.doc);
        if (state.byteLength > 2) {
          this.safeBroadcast(state, peerId);
        }
      }),
    );

    if (this.nostr.onRelayReady) {
      this.cleanups.push(
        this.nostr.onRelayReady(() => {
          if (this.destroyed) return;
          const diff = Y.encodeStateAsUpdate(
            this.doc,
            Y.encodeStateVector(this.ownRelayDoc),
          );
          if (diff.byteLength > 2) {
            this.scheduleNostrPublish();
          }
        }),
      );
    }
  }

  private safeBroadcast(update: Uint8Array, targetPeerId?: string): void {
    try {
      this.webrtc.broadcast(update, targetPeerId);
    } catch {
      // Transport errors must not crash local editing
    }
  }

  private scheduleNostrPublish(): void {
    if (this.destroyed) return;
    if (this.nostrTimer !== null) {
      clearTimeout(this.nostrTimer);
    }
    this.nostrTimer = setTimeout(() => {
      this.nostrTimer = null;
      void this.publishNow();
    }, this.nostrDebounceMs);
  }

  private async publishNow(): Promise<void> {
    if (this.destroyed) return;
    const snapshot = Y.encodeStateAsUpdate(this.doc);
    if (snapshot.byteLength <= 2) return;
    try {
      await this.nostr.publishSnapshot(snapshot);
    } catch {
      // Unreachable relays fail silently and retry quietly
    }
  }

  async flushNostrPublish(): Promise<void> {
    if (this.nostrTimer === null) return;
    clearTimeout(this.nostrTimer);
    this.nostrTimer = null;
    await this.publishNow();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.nostrTimer !== null) {
      clearTimeout(this.nostrTimer);
      this.nostrTimer = null;
    }
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.ownRelayDoc.destroy();
  }
}
