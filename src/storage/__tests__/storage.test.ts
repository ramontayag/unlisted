// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteListEntry,
  getAllLists,
  getListById,
  getMostRecentList,
  getRemovedLists,
  restoreListEntry,
  softDeleteListEntry,
  updateListTitle,
  upsertList,
} from '../listIndex';
import { deriveHandleFromId, generateRandomHandle } from '../handles';
import {
  DEFAULT_PUBLIC_RELAYS,
  getOrCreateDeviceId,
  getOrCreateDisplayName,
  loadDisplayName,
  loadRelayUrls,
  rollDisplayName,
  saveDisplayName,
  saveRelayUrls,
  validateRelayUrl,
} from '../settings';

describe('IndexedDB listIndex', () => {
  beforeEach(async () => {
    const existing = await getAllLists();
    for (const entry of existing) {
      await deleteListEntry(entry.id);
    }
    const removed = await getRemovedLists();
    for (const entry of removed) {
      await deleteListEntry(entry.id);
    }
  });

  it('stores, updates, sorts by lastOpenedAt, and deletes list entries', async () => {
    expect(await getMostRecentList()).toBeUndefined();

    await upsertList({ id: 'a', title: 'Groceries', secret: 'sec-a', lastOpenedAt: 100 });
    await upsertList({ id: 'b', title: 'Toolbox', secret: 'sec-b', lastOpenedAt: 300 });
    await upsertList({ id: 'c', title: 'Trip', secret: 'sec-c', lastOpenedAt: 200 });

    const all = await getAllLists();
    expect(all.map((x) => x.id)).toEqual(['b', 'c', 'a']);
    expect((await getMostRecentList())?.id).toBe('b');

    await updateListTitle('c', 'Summer Trip');
    expect((await getListById('c'))?.title).toBe('Summer Trip');

    await deleteListEntry('b');
    expect((await getAllLists()).map((x) => x.id)).toEqual(['c', 'a']);
  });

  it('soft-deletes, lists removed entries newest-first, and restores them without losing metadata', async () => {
    await upsertList({ id: 'a', title: 'Groceries', secret: 'sec-a', lastOpenedAt: 100 });
    await upsertList({ id: 'b', title: 'Toolbox', secret: 'sec-b', lastOpenedAt: 300 });

    await softDeleteListEntry('a');
    expect((await getAllLists()).map((x) => x.id)).toEqual(['b']);
    expect((await getMostRecentList())?.id).toBe('b');
    expect((await getRemovedLists()).map((x) => x.id)).toEqual(['a']);

    const restored = await restoreListEntry('a');
    expect(restored?.removedAt).toBeUndefined();
    expect(restored?.title).toBe('Groceries');
    expect((await getAllLists()).map((x) => x.id)).toEqual(['b', 'a']);
    expect(await getRemovedLists()).toEqual([]);
  });
});

describe('settings helpers', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates and persists a stable deviceId across calls', () => {
    const id1 = getOrCreateDeviceId();
    const id2 = getOrCreateDeviceId();
    expect(id1.length).toBeGreaterThanOrEqual(16);
    expect(id2).toBe(id1);
  });

  it('validates and normalizes wss:// relay URLs and rejects insecure URLs', () => {
    expect(validateRelayUrl('wss://relay.example.com/')).toEqual({
      ok: true,
      url: 'wss://relay.example.com',
    });
    expect(validateRelayUrl('wss://vpn.home.ts.net:8443/nostr')).toEqual({
      ok: true,
      url: 'wss://vpn.home.ts.net:8443/nostr',
    });
    expect(validateRelayUrl('ws://insecure.example.com').ok).toBe(false);
    expect(validateRelayUrl('https://relay.example.com').ok).toBe(false);
    expect(validateRelayUrl('not-a-url').ok).toBe(false);
    expect(validateRelayUrl('   ').ok).toBe(false);
  });

  it('returns default public relays when unset or invalid, and respects an explicit empty list', () => {
    expect(loadRelayUrls()).toEqual([...DEFAULT_PUBLIC_RELAYS]);

    // Explicitly clearing all relays is preserved across reloads
    saveRelayUrls([]);
    expect(loadRelayUrls()).toEqual([]);

    // Corrupt or non-array values fall back to default relays
    localStorage.setItem('unlisted:relayUrls', '{not-json');
    expect(loadRelayUrls()).toEqual([...DEFAULT_PUBLIC_RELAYS]);

    localStorage.setItem('unlisted:relayUrls', '"not-an-array"');
    expect(loadRelayUrls()).toEqual([...DEFAULT_PUBLIC_RELAYS]);
  });

  it('saves and loads deduplicated valid relay URLs', () => {
    saveRelayUrls(['wss://relay.damus.io/', 'ws://bad.local', 'wss://relay.damus.io', 'wss://nos.lol']);
    expect(loadRelayUrls()).toEqual(['wss://relay.damus.io', 'wss://nos.lol']);
  });

  it('derives deterministic adjective-animal handles and rolls distinct random handles', () => {
    const h1 = deriveHandleFromId('device-alpha');
    const h2 = deriveHandleFromId('device-alpha');
    expect(h1).toMatch(/^[a-z]+-[a-z]+$/);
    expect(h2).toBe(h1);

    const distinct = new Set(
      Array.from({ length: 12 }, (_, i) => deriveHandleFromId(`device-sample-${i}`)),
    );
    expect(distinct.size).toBeGreaterThan(8);

    const rolled = generateRandomHandle(h1);
    expect(rolled).toMatch(/^[a-z]+-[a-z]+$/);
    expect(rolled).not.toBe(h1);
  });

  it('creates, persists, preserves, and rolls local display names', () => {
    const initial = getOrCreateDisplayName('device-abc');
    expect(initial).toMatch(/^[a-z]+-[a-z]+$/);
    expect(loadDisplayName()).toBe(initial);
    expect(getOrCreateDisplayName('device-other')).toBe(initial);

    saveDisplayName('Maya');
    expect(getOrCreateDisplayName('device-abc')).toBe('Maya');

    const next = rollDisplayName('Maya');
    expect(next).toMatch(/^[a-z]+-[a-z]+$/);
    expect(next).not.toBe('Maya');
    expect(loadDisplayName()).toBe(next);

    const nextAgain = rollDisplayName(next);
    expect(nextAgain).toMatch(/^[a-z]+-[a-z]+$/);
    expect(nextAgain).not.toBe(next);
  });
});
