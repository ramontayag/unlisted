import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { finalizeEvent, verifyEvent } from 'nostr-tools/pure';
import { Relay } from 'nostr-tools/relay';
import type { DerivedListKeys } from '../crypto/keys';
import { packSnapshot, unpackSnapshot } from '../crypto/payload';
import type {
  NostrSnapshotMeta,
  NostrTransport,
  RelayConnectionState,
  RelayStatus,
} from './types';

export const UNLISTED_EVENT_KIND = 30078;

export interface RelaySubscriptionLike {
  close(): void;
}

export interface RelayLike {
  readonly url: string;
  readonly connected: boolean;
  onclose: (() => void) | null;
  connect(opts?: { timeout?: number; abort?: AbortSignal }): Promise<void>;
  subscribe(
    filters: Filter[],
    params: {
      onevent?: (event: Event) => void;
      oneose?: () => void;
      onclose?: (reason: string) => void;
    },
  ): RelaySubscriptionLike;
  publish(event: Event): Promise<string>;
  close(): void;
}

export interface NostrRelayTransportOptions {
  keys: DerivedListKeys;
  deviceId: string;
  relayUrls: string[];
  relayFactory?: (url: string) => RelayLike;
  connectTimeoutMs?: number;
  baseRetryMs?: number;
  maxRetryMs?: number;
}

interface RelaySlot {
  url: string;
  state: RelayConnectionState;
  lastError?: string;
  attempts: number;
  relay: RelayLike | null;
  sub: RelaySubscriptionLike | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  closed: boolean;
}

function defaultRelayFactory(url: string): RelayLike {
  return new Relay(url, { enableReconnect: false, enablePing: true });
}

function extractDeviceTag(event: Event): string | undefined {
  for (const tag of event.tags) {
    if (tag[0] === 'd' && typeof tag[1] === 'string') {
      return tag[1];
    }
  }
  return undefined;
}

export class NostrRelayTransport implements NostrTransport {
  private readonly keys: DerivedListKeys;
  private readonly deviceId: string;
  private readonly relayFactory: (url: string) => RelayLike;
  private readonly connectTimeoutMs: number;
  private readonly baseRetryMs: number;
  private readonly maxRetryMs: number;

  private readonly slots = new Map<string, RelaySlot>();
  private readonly seenEventIds = new Set<string>();
  private readonly snapshotHandlers = new Set<
    (update: Uint8Array, meta: NostrSnapshotMeta) => void
  >();
  private readonly relayReadyHandlers = new Set<() => void>();
  private readonly statusHandlers = new Set<(statuses: RelayStatus[]) => void>();

  private lastCreatedAt = 0;
  private destroyed = false;
  private readonly handleOnline = () => {
    if (this.destroyed) return;
    for (const slot of this.slots.values()) {
      if (slot.state === 'unreachable' && !slot.closed) {
        if (slot.retryTimer !== null) {
          clearTimeout(slot.retryTimer);
          slot.retryTimer = null;
        }
        slot.attempts = 0;
        void this.connectSlot(slot);
      }
    }
  };

  constructor(options: NostrRelayTransportOptions) {
    this.keys = options.keys;
    this.deviceId = options.deviceId;
    this.relayFactory = options.relayFactory ?? defaultRelayFactory;
    this.connectTimeoutMs = options.connectTimeoutMs ?? 6000;
    this.baseRetryMs = options.baseRetryMs ?? 3000;
    this.maxRetryMs = options.maxRetryMs ?? 30_000;

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', this.handleOnline);
    }

    this.setRelayUrls(options.relayUrls);
  }

  private nextCreatedAt(): number {
    const nowSec = Math.floor(Date.now() / 1000);
    this.lastCreatedAt = Math.max(nowSec, this.lastCreatedAt + 1);
    return this.lastCreatedAt;
  }

  private emitStatus(): void {
    const statuses = this.getStatuses();
    for (const handler of this.statusHandlers) {
      handler(statuses);
    }
  }

  private clearSlotConnection(slot: RelaySlot): void {
    if (slot.retryTimer !== null) {
      clearTimeout(slot.retryTimer);
      slot.retryTimer = null;
    }
    if (slot.sub) {
      try {
        slot.sub.close();
      } catch {
        // Ignore close errors
      }
      slot.sub = null;
    }
    if (slot.relay) {
      const relay = slot.relay;
      relay.onclose = null;
      slot.relay = null;
      try {
        relay.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  private scheduleRetry(slot: RelaySlot, errorMessage?: string): void {
    if (this.destroyed || slot.closed) return;
    this.clearSlotConnection(slot);
    slot.state = 'unreachable';
    slot.lastError = errorMessage;
    slot.attempts += 1;
    this.emitStatus();

    const delay = Math.min(
      this.baseRetryMs * 2 ** (slot.attempts - 1),
      this.maxRetryMs,
    );
    slot.retryTimer = setTimeout(() => {
      slot.retryTimer = null;
      void this.connectSlot(slot);
    }, delay);
  }

  private async handleIncomingEvent(event: Event): Promise<void> {
    if (this.destroyed) return;
    if (event.kind !== UNLISTED_EVENT_KIND) return;
    if (event.pubkey !== this.keys.nostrPublicKey) return;
    if (this.seenEventIds.has(event.id)) return;
    if (!verifyEvent(event)) return;

    this.seenEventIds.add(event.id);
    if (this.seenEventIds.size > 500) {
      const first = this.seenEventIds.values().next().value;
      if (first !== undefined) this.seenEventIds.delete(first);
    }

    try {
      const update = await unpackSnapshot(event.content, this.keys.aesKey);
      if (this.destroyed) return;
      const meta: NostrSnapshotMeta = {
        eventId: event.id,
        deviceId: extractDeviceTag(event),
      };
      for (const handler of this.snapshotHandlers) {
        handler(update, meta);
      }
    } catch {
      // Ignore malformed or undecryptable events quietly
    }
  }

  private async connectSlot(slot: RelaySlot): Promise<void> {
    if (this.destroyed || slot.closed) return;
    this.clearSlotConnection(slot);
    slot.state = 'connecting';
    slot.lastError = undefined;
    this.emitStatus();

    let relay: RelayLike;
    try {
      relay = this.relayFactory(slot.url);
    } catch {
      this.scheduleRetry(slot, 'Invalid relay');
      return;
    }

    slot.relay = relay;
    relay.onclose = () => {
      if (slot.closed || this.destroyed || slot.relay !== relay) return;
      this.scheduleRetry(slot, 'Disconnected');
    };

    try {
      await relay.connect({ timeout: this.connectTimeoutMs });
    } catch (error) {
      if (slot.closed || this.destroyed || slot.relay !== relay) return;
      const msg = error instanceof Error ? error.message : 'Unreachable';
      this.scheduleRetry(slot, msg);
      return;
    }

    if (slot.closed || this.destroyed || slot.relay !== relay) {
      relay.onclose = null;
      try {
        relay.close();
      } catch {
        // Ignore close errors
      }
      return;
    }

    slot.state = 'connected';
    slot.attempts = 0;
    slot.lastError = undefined;
    this.emitStatus();

    try {
      slot.sub = relay.subscribe(
        [
          {
            kinds: [UNLISTED_EVENT_KIND],
            authors: [this.keys.nostrPublicKey],
          },
        ],
        {
          onevent: (event) => {
            void this.handleIncomingEvent(event);
          },
          oneose: () => {
            if (this.destroyed || slot.closed) return;
            for (const handler of this.relayReadyHandlers) {
              handler();
            }
          },
          onclose: () => {
            if (slot.closed || this.destroyed || slot.relay !== relay) return;
            this.scheduleRetry(slot, 'Subscription closed');
          },
        },
      );
    } catch {
      this.scheduleRetry(slot, 'Subscribe failed');
    }
  }

  setRelayUrls(urls: string[]): void {
    if (this.destroyed) return;
    const uniqueUrls = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
    const nextSet = new Set(uniqueUrls);

    for (const [url, slot] of this.slots.entries()) {
      if (!nextSet.has(url)) {
        slot.closed = true;
        this.clearSlotConnection(slot);
        this.slots.delete(url);
      }
    }

    for (const url of uniqueUrls) {
      if (!this.slots.has(url)) {
        const slot: RelaySlot = {
          url,
          state: 'connecting',
          attempts: 0,
          relay: null,
          sub: null,
          retryTimer: null,
          closed: false,
        };
        this.slots.set(url, slot);
        void this.connectSlot(slot);
      }
    }

    this.emitStatus();
  }

  async publishSnapshot(stateUpdate: Uint8Array): Promise<void> {
    if (this.destroyed) return;
    const connectedRelays: RelayLike[] = [];
    for (const slot of this.slots.values()) {
      if (slot.state === 'connected' && slot.relay?.connected) {
        connectedRelays.push(slot.relay);
      }
    }
    if (connectedRelays.length === 0) return;

    const content = await packSnapshot(stateUpdate, this.keys.aesKey);
    if (this.destroyed) return;

    const event = finalizeEvent(
      {
        kind: UNLISTED_EVENT_KIND,
        created_at: this.nextCreatedAt(),
        tags: [['d', this.deviceId]],
        content,
      },
      this.keys.nostrPrivateKey,
    );

    this.seenEventIds.add(event.id);
    await Promise.allSettled(connectedRelays.map((relay) => relay.publish(event)));
  }

  onSnapshot(handler: (update: Uint8Array, meta: NostrSnapshotMeta) => void): () => void {
    this.snapshotHandlers.add(handler);
    return () => {
      this.snapshotHandlers.delete(handler);
    };
  }

  onRelayReady(handler: () => void): () => void {
    this.relayReadyHandlers.add(handler);
    return () => {
      this.relayReadyHandlers.delete(handler);
    };
  }

  onStatusChange(handler: (statuses: RelayStatus[]) => void): () => void {
    this.statusHandlers.add(handler);
    return () => {
      this.statusHandlers.delete(handler);
    };
  }

  getStatuses(): RelayStatus[] {
    return Array.from(this.slots.values()).map((slot) => ({
      url: slot.url,
      state: slot.state,
      ...(slot.lastError ? { lastError: slot.lastError } : {}),
    }));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('online', this.handleOnline);
    }
    for (const slot of this.slots.values()) {
      slot.closed = true;
      this.clearSlotConnection(slot);
    }
    this.slots.clear();
    this.snapshotHandlers.clear();
    this.relayReadyHandlers.clear();
    this.statusHandlers.clear();
  }
}
