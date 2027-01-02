import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ListDoc } from '../../crdt/listDoc';
import { SyncBridge } from '../bridge';
import type { NostrTransport, RelayStatus, WebRtcTransport } from '../types';

function createMockWebRtc() {
  let updateHandler: ((update: Uint8Array) => void) | null = null;
  let peerJoinHandler: ((peerId: string) => void) | null = null;
  let peerCountHandler: ((count: number) => void) | null = null;
  const broadcasts: Array<{ update: Uint8Array; targetPeerId?: string }> = [];
  let peerCount = 0;

  const transport: WebRtcTransport = {
    broadcast: vi.fn((update: Uint8Array, targetPeerId?: string) => {
      broadcasts.push({ update, targetPeerId });
    }),
    onUpdate(handler) {
      updateHandler = handler;
      return () => {
        if (updateHandler === handler) updateHandler = null;
      };
    },
    onPeerJoin(handler) {
      peerJoinHandler = handler;
      return () => {
        if (peerJoinHandler === handler) peerJoinHandler = null;
      };
    },
    onPeerCountChange(handler) {
      peerCountHandler = handler;
      return () => {
        if (peerCountHandler === handler) peerCountHandler = null;
      };
    },
    getPeerCount: () => peerCount,
    destroy: vi.fn(),
  };

  return {
    transport,
    broadcasts,
    emitUpdate: (u: Uint8Array) => updateHandler?.(u),
    emitPeerJoin: (peerId: string) => {
      peerCount += 1;
      peerCountHandler?.(peerCount);
      peerJoinHandler?.(peerId);
    },
  };
}

function createMockNostr() {
  let snapshotHandler: ((update: Uint8Array, meta: { eventId: string; deviceId?: string }) => void) | null = null;
  let relayReadyHandler: (() => void) | null = null;
  const published: Uint8Array[] = [];
  let shouldReject = false;

  const transport: NostrTransport = {
    publishSnapshot: vi.fn(async (update: Uint8Array) => {
      published.push(update);
      if (shouldReject) {
        throw new Error('relay unreachable');
      }
    }),
    onSnapshot(handler) {
      snapshotHandler = handler;
      return () => {
        if (snapshotHandler === handler) snapshotHandler = null;
      };
    },
    onRelayReady(handler) {
      relayReadyHandler = handler;
      return () => {
        if (relayReadyHandler === handler) relayReadyHandler = null;
      };
    },
    onStatusChange: (_handler: (statuses: RelayStatus[]) => void) => () => {},
    getStatuses: () => [],
    destroy: vi.fn(),
  };

  return {
    transport,
    published,
    setReject: (val: boolean) => {
      shouldReject = val;
    },
    emitSnapshot: (u: Uint8Array, meta: { eventId: string; deviceId?: string }) =>
      snapshotHandler?.(u, meta),
    emitRelayReady: () => relayReadyHandler?.(),
  };
}

describe('SyncBridge loop-free origin bridging', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('forwards local edits immediately to WebRTC and debounces a single Nostr publish', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
      deviceId: 'dev-a',
    });

    list.addTask('Oat milk', 't1');
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(1);
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    // Another edit within 1.5s resets the debounce window
    vi.advanceTimersByTime(1000);
    list.addTask('Coffee beans', 't2');
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(2);
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1499);
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await vi.runAllTimersAsync();
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    // Published snapshot contains both tasks
    const decoded = new ListDoc();
    Y.applyUpdate(decoded.doc, nostr.published[0]);
    expect(decoded.getTasks().map((t) => t.id).sort()).toEqual(['t1', 't2']);

    bridge.destroy();
  });

  it('forwards incoming WebRTC updates to Nostr without echoing back to WebRTC', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
    });

    const remote = new ListDoc();
    remote.addTask('From Sam', 't1');
    const seenOrigins: unknown[] = [];
    list.doc.on('update', (_u, origin) => seenOrigins.push(origin));

    webrtc.emitUpdate(Y.encodeStateAsUpdate(remote.doc));

    expect(seenOrigins).toEqual(['webrtc']);
    expect(webrtc.transport.broadcast).not.toHaveBeenCalled();
    expect(list.getTasks().map((t) => t.title)).toEqual(['From Sam']);

    await vi.advanceTimersByTimeAsync(1500);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);
    expect(webrtc.transport.broadcast).not.toHaveBeenCalled();

    bridge.destroy();
  });

  it('forwards incoming Nostr snapshots to WebRTC without re-publishing to Nostr', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
      deviceId: 'phone',
    });

    const remote = new ListDoc();
    remote.addTask('From Laptop', 't1');
    const seenOrigins: unknown[] = [];
    list.doc.on('update', (_u, origin) => seenOrigins.push(origin));

    nostr.emitSnapshot(Y.encodeStateAsUpdate(remote.doc), { eventId: 'evt-1', deviceId: 'laptop' });

    expect(seenOrigins).toEqual(['nostr']);
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(1);
    expect(list.getTasks().map((t) => t.title)).toEqual(['From Laptop']);

    await vi.advanceTimersByTimeAsync(5000);
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    bridge.destroy();
  });

  it('bridges Sam (WebRTC) <-> Maya Phone (WebRTC + Nostr) <-> Maya Laptop (Nostr) with zero loops', async () => {
    const samList = new ListDoc();
    const phoneList = new ListDoc();
    const laptopList = new ListDoc();

    const samRtc = createMockWebRtc();
    const samNostr = createMockNostr(); // offline / unreachable
    samNostr.setReject(true);

    const phoneRtc = createMockWebRtc();
    const phoneNostr = createMockNostr();

    const laptopRtc = createMockWebRtc(); // no peers
    const laptopNostr = createMockNostr();

    // Wire WebRTC between Sam and Phone
    const origSamBroadcast = samRtc.transport.broadcast;
    samRtc.transport.broadcast = vi.fn((u, target) => {
      origSamBroadcast(u, target);
      phoneRtc.emitUpdate(u);
    });
    const origPhoneRtcBroadcast = phoneRtc.transport.broadcast;
    phoneRtc.transport.broadcast = vi.fn((u, target) => {
      origPhoneRtcBroadcast(u, target);
      samRtc.emitUpdate(u);
    });

    // Wire Nostr relay between Phone and Laptop (with echo-back to sender to simulate relay)
    const deliverRelay = (u: Uint8Array, deviceId: string, eventId: string) => {
      phoneNostr.emitSnapshot(u, { eventId, deviceId });
      laptopNostr.emitSnapshot(u, { eventId, deviceId });
    };
    const origPhonePub = phoneNostr.transport.publishSnapshot;
    phoneNostr.transport.publishSnapshot = vi.fn(async (u) => {
      await origPhonePub(u);
      deliverRelay(u, 'phone', `evt-phone-${phoneNostr.published.length}`);
    });
    const origLaptopPub = laptopNostr.transport.publishSnapshot;
    laptopNostr.transport.publishSnapshot = vi.fn(async (u) => {
      await origLaptopPub(u);
      deliverRelay(u, 'laptop', `evt-laptop-${laptopNostr.published.length}`);
    });

    const samBridge = new SyncBridge(samList.doc, samRtc.transport, samNostr.transport, {
      deviceId: 'sam',
    });
    const phoneBridge = new SyncBridge(phoneList.doc, phoneRtc.transport, phoneNostr.transport, {
      deviceId: 'phone',
    });
    const laptopBridge = new SyncBridge(laptopList.doc, laptopRtc.transport, laptopNostr.transport, {
      deviceId: 'laptop',
    });

    // Sam adds "Buy oat milk" -> Phone receives via WebRTC -> Phone bridges to Nostr -> Laptop receives
    samList.addTask('Buy oat milk', 't1');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(samList.getTasks().map((t) => t.title)).toEqual(['Buy oat milk']);
    expect(phoneList.getTasks().map((t) => t.title)).toEqual(['Buy oat milk']);
    expect(laptopList.getTasks().map((t) => t.title)).toEqual(['Buy oat milk']);

    // Exactly one publish from Phone, zero loops!
    expect(phoneNostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);
    expect(laptopNostr.transport.publishSnapshot).toHaveBeenCalledTimes(0);

    // Now Laptop checks off "Buy oat milk" -> Phone receives via Nostr -> Phone forwards to Sam via WebRTC
    laptopList.toggleTask('t1');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(samList.getTasks()[0].completed).toBe(true);
    expect(phoneList.getTasks()[0].completed).toBe(true);
    expect(laptopList.getTasks()[0].completed).toBe(true);

    // Exactly one publish from Laptop, Phone did NOT re-publish to Nostr!
    expect(laptopNostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);
    expect(phoneNostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    samBridge.destroy();
    phoneBridge.destroy();
    laptopBridge.destroy();
  });

  it('ignores non-transport origins and pushes unpushed local edits on relay ready', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
      deviceId: 'dev-1',
    });

    // Simulate y-indexeddb hydration (origin is an object, neither null nor 'webrtc'/'nostr')
    const persisted = new ListDoc();
    persisted.addTask('Offline task', 't1');
    const persistedUpdate = Y.encodeStateAsUpdate(persisted.doc);
    const fakePersistenceOrigin = { name: 'IndexeddbPersistence' };
    Y.applyUpdate(list.doc, persistedUpdate, fakePersistenceOrigin);

    await vi.advanceTimersByTimeAsync(5000);
    expect(webrtc.transport.broadcast).not.toHaveBeenCalled();
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    // Relay connects and finishes EOSE without having our offline task
    nostr.emitRelayReady();
    await vi.advanceTimersByTimeAsync(1500);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    // If relay already has our device snapshot matching local state, do not re-publish
    nostr.emitSnapshot(persistedUpdate, { eventId: 'evt-own', deviceId: 'dev-1' });
    nostr.emitRelayReady();
    await vi.advanceTimersByTimeAsync(5000);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    bridge.destroy();
  });

  it('sends full doc state to newly joined WebRTC peer only when non-empty', () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport);

    webrtc.emitPeerJoin('peer-empty');
    expect(webrtc.transport.broadcast).not.toHaveBeenCalled();

    list.addTask('Milk', 't1');
    vi.mocked(webrtc.transport.broadcast).mockClear();

    webrtc.emitPeerJoin('peer-2');
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(1);
    expect(webrtc.transport.broadcast).toHaveBeenCalledWith(expect.any(Uint8Array), 'peer-2');

    bridge.destroy();
  });

  it('flushes pending debounced publish immediately via flushNostrPublish()', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
    });

    list.addTask('Before sleep', 't1');
    expect(nostr.transport.publishSnapshot).not.toHaveBeenCalled();

    await bridge.flushNostrPublish();
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    bridge.destroy();
  });

  it('syncs local Y.UndoManager undo and redo edits to WebRTC and Nostr', async () => {
    const list = new ListDoc();
    const webrtc = createMockWebRtc();
    const nostr = createMockNostr();
    const bridge = new SyncBridge(list.doc, webrtc.transport, nostr.transport, {
      nostrDebounceMs: 1500,
    });

    list.addTask('Buy oat milk', 't1');
    list.renameTask('t1', 'Accidental');
    await vi.advanceTimersByTimeAsync(1500);
    vi.mocked(webrtc.transport.broadcast).mockClear();
    vi.mocked(nostr.transport.publishSnapshot).mockClear();

    expect(list.undo().undone).toBe(true);
    expect(list.getTasks()[0].title).toBe('Buy oat milk');
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    vi.mocked(webrtc.transport.broadcast).mockClear();
    vi.mocked(nostr.transport.publishSnapshot).mockClear();

    expect(list.redo().redone).toBe(true);
    expect(list.getTasks()[0].title).toBe('Accidental');
    expect(webrtc.transport.broadcast).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(nostr.transport.publishSnapshot).toHaveBeenCalledTimes(1);

    bridge.destroy();
  });
});
