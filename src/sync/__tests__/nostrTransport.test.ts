import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Event } from 'nostr-tools/core';
import type { Filter } from 'nostr-tools/filter';
import { verifyEvent } from 'nostr-tools/pure';
import * as Y from 'yjs';
import { deriveListKeys } from '../../crypto/keys';
import { unpackSnapshot } from '../../crypto/payload';
import { generateSecret } from '../../crypto/secret';
import { ListDoc } from '../../crdt/listDoc';
import {
  NostrRelayTransport,
  UNLISTED_EVENT_KIND,
  type RelayLike,
  type RelaySubscriptionLike,
} from '../nostrTransport';

class FakeRelay implements RelayLike {
  readonly url: string;
  connected = false;
  onclose: (() => void) | null = null;
  connectAttempts = 0;
  publishedEvents: Event[] = [];
  lastFilters: Filter[] | null = null;
  shouldFailConnect = false;
  private subCallbacks: {
    onevent?: (event: Event) => void;
    oneose?: () => void;
    onclose?: (reason: string) => void;
  } | null = null;

  constructor(url: string) {
    this.url = url;
  }

  async connect(): Promise<void> {
    this.connectAttempts += 1;
    if (this.shouldFailConnect) {
      throw new Error('connect failed');
    }
    this.connected = true;
  }

  subscribe(
    filters: Filter[],
    params: {
      onevent?: (event: Event) => void;
      oneose?: () => void;
      onclose?: (reason: string) => void;
    },
  ): RelaySubscriptionLike {
    this.lastFilters = filters;
    this.subCallbacks = params;
    return {
      close: () => {
        this.subCallbacks = null;
      },
    };
  }

  async publish(event: Event): Promise<string> {
    if (!this.connected) throw new Error('not connected');
    this.publishedEvents.push(event);
    return 'ok';
  }

  close(): void {
    this.connected = false;
    this.subCallbacks = null;
  }

  emitEvent(event: Event): void {
    this.subCallbacks?.onevent?.(event);
  }

  emitEose(): void {
    this.subCallbacks?.oneose?.();
  }

  simulateDrop(): void {
    this.connected = false;
    this.onclose?.();
  }
}

describe('NostrRelayTransport', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('publishes valid signed kind:30078 snapshots with ["d", deviceId] encrypted for peers', async () => {
    const secret = generateSecret();
    const keysA = await deriveListKeys(secret);
    const keysB = await deriveListKeys(secret);
    const relays = new Map<string, FakeRelay>();

    const transportA = new NostrRelayTransport({
      keys: keysA,
      deviceId: 'device-a',
      relayUrls: ['wss://relay.one'],
      relayFactory: (url) => {
        const r = new FakeRelay(url);
        relays.set(url, r);
        return r;
      },
    });

    await vi.runOnlyPendingTimersAsync();
    const relay = relays.get('wss://relay.one')!;
    expect(relay.connected).toBe(true);
    expect(relay.lastFilters).toEqual([
      { kinds: [UNLISTED_EVENT_KIND], authors: [keysA.nostrPublicKey] },
    ]);

    const doc = new ListDoc();
    doc.addTask('Buy oat milk', 't1');
    await transportA.publishSnapshot(Y.encodeStateAsUpdate(doc.doc));

    expect(relay.publishedEvents).toHaveLength(1);
    const evt = relay.publishedEvents[0];
    expect(evt.kind).toBe(30078);
    expect(evt.pubkey).toBe(keysA.nostrPublicKey);
    expect(evt.tags).toEqual([['d', 'device-a']]);
    expect(verifyEvent(evt)).toBe(true);

    // Ciphertext must not contain plaintext task name
    expect(evt.content).not.toContain('oat milk');

    // Peer B with same #secret decrypts and decompresses cleanly
    const unpacked = await unpackSnapshot(evt.content, keysB.aesKey);
    const docB = new ListDoc();
    Y.applyUpdate(docB.doc, unpacked, 'nostr');
    expect(docB.getTasks().map((t) => t.title)).toEqual(['Buy oat milk']);

    // Peer B transport receives the event and emits snapshot + deviceId
    const received: Array<{ title: string; deviceId?: string }> = [];
    const transportB = new NostrRelayTransport({
      keys: keysB,
      deviceId: 'device-b',
      relayUrls: ['wss://relay.b'],
      relayFactory: (url) => {
        const r = new FakeRelay(url);
        relays.set(url, r);
        return r;
      },
    });
    transportB.onSnapshot(async (update, meta) => {
      const peerDoc = new ListDoc();
      Y.applyUpdate(peerDoc.doc, update, 'nostr');
      received.push({ title: peerDoc.getTasks()[0].title, deviceId: meta.deviceId });
    });

    await vi.runOnlyPendingTimersAsync();
    const relayB = relays.get('wss://relay.b')!;
    relayB.emitEvent(evt);
    await vi.waitFor(() => {
      expect(received).toEqual([{ title: 'Buy oat milk', deviceId: 'device-a' }]);
    });

    // Duplicate event ID is ignored
    relayB.emitEvent(evt);
    await Promise.resolve();
    await Promise.resolve();
    expect(received).toHaveLength(1);

    transportA.destroy();
    transportB.destroy();
  });

  it('fails silently on unreachable VPN relays, reports unreachable status, and retries with backoff', async () => {
    const keys = await deriveListKeys(generateSecret());
    const created: FakeRelay[] = [];

    const transport = new NostrRelayTransport({
      keys,
      deviceId: 'dev-1',
      relayUrls: ['wss://vpn.internal'],
      baseRetryMs: 1000,
      maxRetryMs: 4000,
      relayFactory: (url) => {
        const r = new FakeRelay(url);
        r.shouldFailConnect = created.length < 2; // fail first 2 attempts, succeed on 3rd
        created.push(r);
        return r;
      },
    });

    await Promise.resolve();
    await Promise.resolve();
    expect(transport.getStatuses()).toEqual([
      { url: 'wss://vpn.internal', state: 'unreachable', lastError: 'connect failed' },
    ]);
    expect(created).toHaveLength(1);

    // 1st retry after 1000ms (still fails)
    await vi.advanceTimersByTimeAsync(1000);
    expect(created).toHaveLength(2);
    expect(transport.getStatuses()[0].state).toBe('unreachable');

    // 2nd retry after 2000ms backoff (succeeds)
    await vi.advanceTimersByTimeAsync(2000);
    expect(created).toHaveLength(3);
    expect(transport.getStatuses()[0].state).toBe('connected');

    // Dynamic relay URL update closes removed relay and connects added relay
    transport.setRelayUrls(['wss://public.relay']);
    expect(created[2].connected).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(transport.getStatuses()).toEqual([{ url: 'wss://public.relay', state: 'connected' }]);

    transport.destroy();
  });

  it('emits onRelayReady when a relay completes EOSE', async () => {
    const keys = await deriveListKeys(generateSecret());
    let relayRef: FakeRelay | null = null;
    const readySpy = vi.fn();

    const transport = new NostrRelayTransport({
      keys,
      deviceId: 'dev-1',
      relayUrls: ['wss://relay.ready'],
      relayFactory: (url) => {
        relayRef = new FakeRelay(url);
        return relayRef;
      },
    });
    transport.onRelayReady(readySpy);

    await Promise.resolve();
    await Promise.resolve();
    relayRef!.emitEose();
    expect(readySpy).toHaveBeenCalledTimes(1);

    transport.destroy();
  });
});
