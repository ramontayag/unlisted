import { useCallback, useEffect, useRef, useState } from 'react';
import { IndexeddbPersistence } from 'y-indexeddb';
import { deriveListKeys } from '../crypto/keys';
import {
  extractSecretFromInput,
  generateSecret,
  parseSecretFromHash,
} from '../crypto/secret';
import {
  DEFAULT_LIST_TITLE,
  ListDoc,
  type CommentItem,
  type DeletedSectionSnapshot,
  type DeletedTasksSnapshot,
  type ListSnapshot,
  type SectionItem,
  type TaskItem,
} from '../crdt/listDoc';
import {
  parseInlineSectionPrefix,
  type ParsedTaskInput,
} from '../crdt/parseTaskList';
import {
  describeRemoteChanges,
  getNotificationPermission,
  isNotificationSupported,
  requestNotificationPermission,
  showAppNotification,
} from '../notifications/notify';
import {
  deleteListDatabase,
  deleteListEntry,
  getAllLists,
  getListById,
  getMostRecentList,
  getRemovedLists,
  type ListIndexEntry,
  restoreListEntry,
  softDeleteListEntry,
  updateListTitle,
  upsertList,
} from '../storage/listIndex';
import {
  requestStoragePersistence,
  type StoragePersistenceStatus,
} from '../storage/persist';
import { deriveHandleFromId } from '../storage/handles';
import {
  getOrCreateDeviceId,
  getOrCreateDisplayName,
  loadNotificationsEnabled,
  loadRelayUrls,
  rollDisplayName,
  saveDisplayName,
  saveNotificationsEnabled,
  saveRelayUrls,
  validateRelayUrl,
} from '../storage/settings';
import { SyncBridge } from '../sync/bridge';
import { NostrRelayTransport } from '../sync/nostrTransport';
import type { RelayStatus } from '../sync/types';
import { createWebRtcTransport } from '../sync/webrtcTransport';

export type UndoAction =
  | { kind: 'tasks'; snapshot: DeletedTasksSnapshot }
  | { kind: 'section'; snapshot: DeletedSectionSnapshot };

export interface UndoEntry {
  id: string;
  listId: string;
  label: string;
  action: UndoAction;
}

export interface ListUndoEntry {
  id: string;
  listId: string;
  label: string;
  wasActive: boolean;
}

export interface CommentUndoEntry {
  id: string;
  listId: string;
  label: string;
  comment: CommentItem;
}

export interface RelayUndoEntry {
  id: string;
  label: string;
  url: string;
  index: number;
}

const UNDO_TIMEOUT_MS = 8000;

interface ActiveSession {
  listId: string;
  secret: string;
  listDoc: ListDoc;
  persistence: IndexeddbPersistence;
  nostr: NostrRelayTransport;
  bridge: SyncBridge;
  cleanup: () => void;
}

function buildShareUrl(secret: string): string {
  if (typeof window === 'undefined') return `#${secret}`;
  const base = window.location.href.split('#')[0];
  return `${base}#${secret}`;
}

export function useUnlistedApp() {
  const [ready, setReady] = useState(false);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [activeSecret, setActiveSecret] = useState<string>('');
  const [title, setTitleState] = useState<string>(DEFAULT_LIST_TITLE);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [listUndo, setListUndo] = useState<ListUndoEntry | null>(null);
  const [commentUndo, setCommentUndo] = useState<CommentUndoEntry | null>(null);
  const [relayUndo, setRelayUndo] = useState<RelayUndoEntry | null>(null);
  const [lists, setLists] = useState<ListIndexEntry[]>([]);
  const [removedLists, setRemovedLists] = useState<ListIndexEntry[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [peerCount, setPeerCount] = useState<number>(0);
  const [relayUrls, setRelayUrls] = useState<string[]>(() => loadRelayUrls());
  const [relayStatuses, setRelayStatuses] = useState<RelayStatus[]>([]);
  const [storageStatus, setStorageStatus] =
    useState<StoragePersistenceStatus>('not-persisted');
  const [deviceId, setDeviceId] = useState<string>(() => getOrCreateDeviceId());
  const [displayName, setDisplayNameState] = useState<string>(() =>
    getOrCreateDisplayName(deviceId),
  );
  const [notificationsEnabled, setNotificationsEnabledState] = useState<boolean>(() =>
    loadNotificationsEnabled(),
  );
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermission());

  const sessionRef = useRef<ActiveSession | null>(null);
  const relayUrlsRef = useRef<string[]>(relayUrls);
  const deviceIdRef = useRef<string>(deviceId);
  const displayNameRef = useRef<string>(displayName);
  const notificationsEnabledRef = useRef<boolean>(notificationsEnabled);
  const prevSnapshotRef = useRef<ListSnapshot | null>(null);
  const undoStackRef = useRef<UndoEntry[]>(undoStack);
  const listUndoRef = useRef<ListUndoEntry | null>(listUndo);
  const commentUndoRef = useRef<CommentUndoEntry | null>(commentUndo);
  const relayUndoRef = useRef<RelayUndoEntry | null>(relayUndo);
  const sessionOpenedAtRef = useRef<number>(0);
  const openVersionRef = useRef<number>(0);
  const pendingOpenListIdRef = useRef<string | null>(null);

  relayUrlsRef.current = relayUrls;
  displayNameRef.current = displayName;
  notificationsEnabledRef.current = notificationsEnabled;
  undoStackRef.current = undoStack;
  listUndoRef.current = listUndo;
  commentUndoRef.current = commentUndo;
  relayUndoRef.current = relayUndo;

  useEffect(() => {
    if (undoStack.length === 0) return;
    const timer = setTimeout(() => {
      setUndoStack([]);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [undoStack]);

  useEffect(() => {
    if (!listUndo) return;
    const timer = setTimeout(() => {
      setListUndo(null);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [listUndo]);

  useEffect(() => {
    if (!commentUndo) return;
    const timer = setTimeout(() => {
      setCommentUndo(null);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [commentUndo]);

  useEffect(() => {
    if (!relayUndo) return;
    const timer = setTimeout(() => {
      setRelayUndo(null);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [relayUndo]);

  const refreshLists = useCallback(async () => {
    const [entries, removed] = await Promise.all([getAllLists(), getRemovedLists()]);
    setLists(entries);
    setRemovedLists(removed);
  }, []);

  const teardownSession = useCallback(() => {
    const current = sessionRef.current;
    if (current) {
      sessionRef.current = null;
      current.cleanup();
    }
  }, []);

  const openSecret = useCallback(
    async (secret: string, options?: { updateHash?: boolean }) => {
      const version = (openVersionRef.current += 1);
      if (options?.updateHash !== false && typeof window !== 'undefined') {
        const targetHash = `#${secret}`;
        if (window.location.hash !== targetHash) {
          window.history.replaceState(null, '', targetHash);
        }
      }

      const keys = await deriveListKeys(secret);
      if (version !== openVersionRef.current) return;
      pendingOpenListIdRef.current = keys.listId;

      teardownSession();

      const listDoc = new ListDoc();
      const persistence = new IndexeddbPersistence(
        `unlisted-doc-${keys.listId}`,
        listDoc.doc,
      );

      if (!deviceIdRef.current) {
        deviceIdRef.current = getOrCreateDeviceId();
        setDeviceId(deviceIdRef.current);
      }

      sessionOpenedAtRef.current = Date.now();
      prevSnapshotRef.current = listDoc.getSnapshot();

      const webrtc = createWebRtcTransport(keys);
      const nostr = new NostrRelayTransport({
        keys,
        deviceId: deviceIdRef.current,
        relayUrls: relayUrlsRef.current,
      });
      const bridge = new SyncBridge(listDoc.doc, webrtc, nostr, {
        deviceId: deviceIdRef.current,
        nostrDebounceMs: 1500,
      });

      const syncSnapshotToReact = (origin?: unknown) => {
        if (version !== openVersionRef.current) return;
        const snap = listDoc.getSnapshot();
        const prev = prevSnapshotRef.current;

        if (
          prev &&
          notificationsEnabledRef.current &&
          (origin === 'webrtc' || origin === 'nostr') &&
          Date.now() - sessionOpenedAtRef.current > 2000 &&
          (typeof document === 'undefined' || document.visibilityState === 'hidden')
        ) {
          const summary = describeRemoteChanges(prev, snap, deviceIdRef.current, keys.listId);
          if (summary) {
            void showAppNotification({ ...summary, url: buildShareUrl(secret) });
          }
        }

        prevSnapshotRef.current = snap;
        setTitleState(snap.title);
        setSections(snap.sections);
        setTasks(snap.tasks);
        setComments(snap.comments);
        void updateListTitle(keys.listId, snap.title).then(() => {
          if (version === openVersionRef.current) {
            void refreshLists();
          }
        });
      };

      const handleDocUpdate = (_update: Uint8Array, origin: unknown) => {
        syncSnapshotToReact(origin);
      };
      listDoc.doc.on('update', handleDocUpdate);
      const unsubDoc = () => listDoc.doc.off('update', handleDocUpdate);
      const unsubPeerCount = webrtc.onPeerCountChange((count) => {
        if (version === openVersionRef.current) {
          setPeerCount(count);
        }
      });
      const unsubRelayStatus = nostr.onStatusChange((statuses) => {
        if (version === openVersionRef.current) {
          setRelayStatuses(statuses);
        }
      });

      setActiveListId(keys.listId);
      setActiveSecret(secret);
      setUndoStack([]);
      setCommentUndo(null);
      setPeerCount(webrtc.getPeerCount());
      setRelayStatuses(nostr.getStatuses());
      setTitleState(listDoc.getTitle());
      setSections(listDoc.getSections());
      setTasks(listDoc.getTasks());
      setComments(listDoc.getComments());

      const existingEntry = await getListById(keys.listId);
      if (version !== openVersionRef.current) {
        unsubDoc();
        unsubPeerCount();
        unsubRelayStatus();
        bridge.destroy();
        webrtc.destroy();
        nostr.destroy();
        void persistence.destroy();
        listDoc.destroy();
        return;
      }

      await upsertList({
        id: keys.listId,
        title: existingEntry?.title || listDoc.getTitle(),
        secret,
        lastOpenedAt: Date.now(),
      });
      if (version !== openVersionRef.current) {
        unsubDoc();
        unsubPeerCount();
        unsubRelayStatus();
        bridge.destroy();
        webrtc.destroy();
        nostr.destroy();
        void persistence.destroy();
        listDoc.destroy();
        return;
      }
      await refreshLists();

      const handleSynced = () => {
        if (version !== openVersionRef.current) return;
        syncSnapshotToReact();
      };
      persistence.once('synced', handleSynced);

      sessionRef.current = {
        listId: keys.listId,
        secret,
        listDoc,
        persistence,
        nostr,
        bridge,
        cleanup: () => {
          unsubDoc();
          unsubPeerCount();
          unsubRelayStatus();
          bridge.destroy();
          webrtc.destroy();
          nostr.destroy();
          void persistence.destroy();
          listDoc.destroy();
        },
      };
      pendingOpenListIdRef.current = null;

      setReady(true);
    },
    [refreshLists, teardownSession],
  );

  // Initial startup: request persistent storage & resolve hash or most recent list
  useEffect(() => {
    let cancelled = false;
    deviceIdRef.current = getOrCreateDeviceId();

    void requestStoragePersistence().then((status) => {
      if (!cancelled) setStorageStatus(status);
    });

    const boot = async () => {
      const fromHash =
        typeof window !== 'undefined' ? parseSecretFromHash(window.location.hash) : null;
      if (fromHash) {
        await openSecret(fromHash, { updateHash: false });
        return;
      }
      const recent = await getMostRecentList();
      if (cancelled) return;
      if (recent) {
        await openSecret(recent.secret, { updateHash: true });
      } else {
        const fresh = generateSecret();
        await openSecret(fresh, { updateHash: true });
      }
    };

    void boot();

    return () => {
      cancelled = true;
      openVersionRef.current += 1;
      teardownSession();
    };
  }, [openSecret, teardownSession]);

  // Listen to hashchange, online/offline, and visibilitychange/pagehide flush
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onHashChange = () => {
      const secret = parseSecretFromHash(window.location.hash);
      if (secret && secret !== sessionRef.current?.secret) {
        void openSecret(secret, { updateHash: false });
      }
    };
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    const onFlush = () => {
      void sessionRef.current?.bridge.flushNostrPublish();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        onFlush();
      }
    };

    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('pagehide', onFlush);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('pagehide', onFlush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [openSecret]);

  // Actions
  const setTitle = useCallback((nextTitle: string) => {
    sessionRef.current?.listDoc.setTitle(nextTitle);
  }, []);

  const resolveAuthorIdentity = useCallback(() => {
    const effectiveName =
      displayNameRef.current.trim() || deriveHandleFromId(deviceIdRef.current);
    if (displayNameRef.current.trim().length === 0) {
      setDisplayNameState(effectiveName);
      displayNameRef.current = effectiveName;
      saveDisplayName(effectiveName);
    }
    return { author: effectiveName, deviceId: deviceIdRef.current };
  }, []);

  const addTask = useCallback(
    (taskTitle: string, sectionId?: string | null) => {
      const trimmed = taskTitle.trim();
      if (!trimmed) return;
      const identity = resolveAuthorIdentity();
      const prefixed = parseInlineSectionPrefix(trimmed);
      if (prefixed) {
        sessionRef.current?.listDoc.addTasks(
          [{ title: prefixed.title, sectionTitle: prefixed.sectionTitle }],
          identity,
        );
        return;
      }
      sessionRef.current?.listDoc.addTask(trimmed, undefined, {
        sectionId: sectionId ?? null,
        ...identity,
      });
    },
    [resolveAuthorIdentity],
  );

  const addTasks = useCallback(
    (items: ReadonlyArray<ParsedTaskInput>, defaultSectionId?: string | null) => {
      const identity = resolveAuthorIdentity();
      sessionRef.current?.listDoc.addTasks(items, {
        defaultSectionId: defaultSectionId ?? null,
        ...identity,
      });
    },
    [resolveAuthorIdentity],
  );

  const addSection = useCallback((sectionTitle: string): SectionItem | null => {
    return sessionRef.current?.listDoc.addSection(sectionTitle) ?? null;
  }, []);

  const renameSection = useCallback((id: string, nextTitle: string) => {
    sessionRef.current?.listDoc.renameSection(id, nextTitle);
  }, []);

  const moveSection = useCallback((id: string, direction: 'up' | 'down') => {
    sessionRef.current?.listDoc.moveSection(id, direction);
  }, []);

  const moveSectionToIndex = useCallback((id: string, targetIndex: number) => {
    sessionRef.current?.listDoc.moveSectionToIndex(id, targetIndex);
  }, []);

  const deleteSection = useCallback((id: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.deleteSectionWithSnapshot(id);
    if (snap) {
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label: `Deleted section "${snap.section.title}"`,
        action: { kind: 'section', snapshot: snap },
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const setTaskSection = useCallback((taskId: string, sectionId: string | null) => {
    sessionRef.current?.listDoc.setTaskSection(taskId, sectionId);
  }, []);

  const moveTask = useCallback(
    (taskId: string, targetSectionId: string | null, targetIndex?: number) => {
      sessionRef.current?.listDoc.moveTask(taskId, targetSectionId, targetIndex);
    },
    [],
  );

  const toggleTask = useCallback((id: string) => {
    sessionRef.current?.listDoc.toggleTask(id);
  }, []);

  const renameTask = useCallback((id: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    sessionRef.current?.listDoc.renameTask(id, trimmed);
  }, []);

  const deleteTask = useCallback((id: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.deleteTaskWithSnapshot(id);
    if (snap && snap.tasks.length > 0) {
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label: `Deleted "${snap.tasks[0].title}"`,
        action: { kind: 'tasks', snapshot: snap },
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const clearCompleted = useCallback((sectionId?: string | null) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.clearCompletedWithSnapshot(sectionId);
    if (snap && snap.tasks.length > 0) {
      const count = snap.tasks.length;
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label:
          count === 1
            ? 'Cleared 1 completed item'
            : `Cleared ${count} completed items`,
        action: { kind: 'tasks', snapshot: snap },
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const undoDelete = useCallback(() => {
    const latest = undoStackRef.current[undoStackRef.current.length - 1];
    if (!latest) return;
    if (sessionRef.current?.listId === latest.listId) {
      if (latest.action.kind === 'section') {
        sessionRef.current.listDoc.restoreDeletedSection(latest.action.snapshot);
      } else {
        sessionRef.current.listDoc.restoreDeleted(latest.action.snapshot);
      }
    }
    setUndoStack((prev) => prev.filter((item) => item.id !== latest.id));
  }, []);

  const dismissUndo = useCallback(() => {
    setUndoStack([]);
  }, []);

  const addComment = useCallback(
    (taskId: string, body: string) => {
      const identity = resolveAuthorIdentity();
      sessionRef.current?.listDoc.addComment(taskId, body, identity);
    },
    [resolveAuthorIdentity],
  );

  const deleteComment = useCallback((commentId: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const existing = session.listDoc.getComments().find((c) => c.id === commentId);
    if (!existing) return;
    if (session.listDoc.deleteComment(commentId)) {
      setCommentUndo({
        id: crypto.randomUUID(),
        listId: session.listId,
        label: 'Deleted comment',
        comment: existing,
      });
    }
  }, []);

  const undoDeleteComment = useCallback(() => {
    const latest = commentUndoRef.current;
    if (!latest) return;
    if (sessionRef.current?.listId === latest.listId) {
      sessionRef.current.listDoc.restoreComment(latest.comment);
    }
    setCommentUndo(null);
  }, []);

  const dismissCommentUndo = useCallback(() => {
    setCommentUndo(null);
  }, []);

  const setDisplayName = useCallback((name: string) => {
    setDisplayNameState(name);
    displayNameRef.current = name;
    if (name.trim().length > 0) {
      saveDisplayName(name.trim());
    }
  }, []);

  const commitDisplayName = useCallback((name?: string) => {
    const candidate =
      (name ?? displayNameRef.current).trim() || deriveHandleFromId(deviceIdRef.current);
    setDisplayNameState(candidate);
    displayNameRef.current = candidate;
    saveDisplayName(candidate);
    sessionRef.current?.listDoc.setAuthorName(deviceIdRef.current, candidate);
  }, []);

  const randomizeDisplayName = useCallback(() => {
    const next = rollDisplayName(displayNameRef.current);
    setDisplayNameState(next);
    displayNameRef.current = next;
    sessionRef.current?.listDoc.setAuthorName(deviceIdRef.current, next);
  }, []);

  const toggleNotifications = useCallback(async () => {
    if (notificationsEnabledRef.current) {
      setNotificationsEnabledState(false);
      saveNotificationsEnabled(false);
      return;
    }
    const perm = await requestNotificationPermission();
    setNotificationPermission(perm);
    if (perm === 'granted') {
      setNotificationsEnabledState(true);
      saveNotificationsEnabled(true);
    } else {
      setNotificationsEnabledState(false);
      saveNotificationsEnabled(false);
    }
  }, []);

  const sendTestNotification = useCallback(async (): Promise<boolean> => {
    return showAppNotification({
      title: 'Unlisted',
      body: 'Notifications are turned on for this device.',
      tag: 'unlisted-test',
      url: activeSecret ? buildShareUrl(activeSecret) : undefined,
    });
  }, [activeSecret]);

  const createNewList = useCallback(async () => {
    const fresh = generateSecret();
    await openSecret(fresh, { updateHash: true });
  }, [openSecret]);

  const switchToList = useCallback(
    async (entry: ListIndexEntry) => {
      if (entry.secret === sessionRef.current?.secret) return;
      await openSecret(entry.secret, { updateHash: true });
    },
    [openSecret],
  );

  const openSecretInput = useCallback(
    async (input: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const secret = extractSecretFromInput(input);
      if (!secret) {
        return { ok: false, error: 'Paste a valid list link or #secret.' };
      }
      await openSecret(secret, { updateHash: true });
      return { ok: true };
    },
    [openSecret],
  );

  const forgetList = useCallback(
    async (id: string) => {
      const wasActive =
        sessionRef.current?.listId === id || pendingOpenListIdRef.current === id;
      if (wasActive) {
        // Cancel any in-flight open for this list so it cannot resurrect the entry via upsertList.
        openVersionRef.current += 1;
        pendingOpenListIdRef.current = null;
      }
      const removed = await softDeleteListEntry(id);
      const remaining = await getAllLists();
      const nextRemoved = await getRemovedLists();
      setLists(remaining);
      setRemovedLists(nextRemoved);
      if (wasActive) {
        if (remaining.length > 0) {
          await openSecret(remaining[0].secret, { updateHash: true });
        } else {
          await createNewList();
        }
      }
      if (removed) {
        const displayTitle = removed.title || 'Untitled list';
        setListUndo({
          id: crypto.randomUUID(),
          listId: removed.id,
          label: `Removed "${displayTitle}"`,
          wasActive,
        });
      }
    },
    [createNewList, openSecret],
  );

  const restoreList = useCallback(
    async (id: string, options?: { open?: boolean }) => {
      if (listUndoRef.current?.listId === id) {
        setListUndo(null);
      }
      const restored = await restoreListEntry(id);
      await refreshLists();
      if (restored && options?.open) {
        await openSecret(restored.secret, { updateHash: true });
      }
    },
    [openSecret, refreshLists],
  );

  const undoRemoveList = useCallback(async () => {
    const latest = listUndoRef.current;
    if (!latest) return;
    await restoreList(latest.listId, { open: latest.wasActive });
  }, [restoreList]);

  const dismissListUndo = useCallback(() => {
    setListUndo(null);
  }, []);

  const permanentlyDeleteList = useCallback(
    async (id: string) => {
      if (sessionRef.current?.listId === id) return;
      await deleteListEntry(id);
      await deleteListDatabase(id);
      if (listUndoRef.current?.listId === id) {
        setListUndo(null);
      }
      await refreshLists();
    },
    [refreshLists],
  );

  const addRelayUrl = useCallback(
    (input: string): { ok: true } | { ok: false; error: string } => {
      const result = validateRelayUrl(input);
      if (!result.ok) return result;
      if (relayUrlsRef.current.includes(result.url)) {
        return { ok: false, error: 'That relay is already configured.' };
      }
      const next = [...relayUrlsRef.current, result.url];
      setRelayUrls(next);
      saveRelayUrls(next);
      sessionRef.current?.nostr.setRelayUrls(next);
      return { ok: true };
    },
    [],
  );

  const updateRelayUrl = useCallback(
    (
      previousUrl: string,
      nextInput: string,
    ): { ok: true } | { ok: false; error: string } => {
      const result = validateRelayUrl(nextInput);
      if (!result.ok) return result;
      if (result.url === previousUrl) {
        return { ok: true };
      }
      if (relayUrlsRef.current.includes(result.url)) {
        return { ok: false, error: 'That relay is already configured.' };
      }
      const next = relayUrlsRef.current.map((u) => (u === previousUrl ? result.url : u));
      setRelayUrls(next);
      saveRelayUrls(next);
      sessionRef.current?.nostr.setRelayUrls(next);
      return { ok: true };
    },
    [],
  );

  const removeRelayUrl = useCallback((url: string) => {
    const index = relayUrlsRef.current.indexOf(url);
    if (index === -1) return;
    const next = relayUrlsRef.current.filter((u) => u !== url);
    setRelayUrls(next);
    saveRelayUrls(next);
    sessionRef.current?.nostr.setRelayUrls(next);
    setRelayUndo({
      id: crypto.randomUUID(),
      label: `Removed ${url.replace('wss://', '')}`,
      url,
      index,
    });
  }, []);

  const undoRemoveRelay = useCallback(() => {
    const latest = relayUndoRef.current;
    if (!latest) return;
    setRelayUndo(null);
    if (relayUrlsRef.current.includes(latest.url)) return;
    const next = [...relayUrlsRef.current];
    const insertAt = Math.min(Math.max(latest.index, 0), next.length);
    next.splice(insertAt, 0, latest.url);
    setRelayUrls(next);
    saveRelayUrls(next);
    sessionRef.current?.nostr.setRelayUrls(next);
  }, []);

  const dismissRelayUndo = useCallback(() => {
    setRelayUndo(null);
  }, []);

  return {
    ready,
    activeListId,
    shareUrl: activeSecret ? buildShareUrl(activeSecret) : '',
    title,
    sections,
    tasks,
    comments,
    lists,
    removedLists,
    isOnline,
    peerCount,
    relayUrls,
    relayStatuses,
    storageStatus,
    deviceId,
    displayName,
    defaultDisplayName: deriveHandleFromId(deviceId),
    notificationsSupported: isNotificationSupported(),
    notificationPermission,
    notificationsEnabled,
    setTitle,
    addTask,
    addTasks,
    addSection,
    renameSection,
    moveSection,
    moveSectionToIndex,
    deleteSection,
    setTaskSection,
    moveTask,
    toggleTask,
    renameTask,
    deleteTask,
    clearCompleted,
    activeUndo: undoStack.length > 0 ? undoStack[undoStack.length - 1] : null,
    undoDelete,
    dismissUndo,
    listUndo,
    restoreList,
    undoRemoveList,
    dismissListUndo,
    permanentlyDeleteList,
    commentUndo,
    undoDeleteComment,
    dismissCommentUndo,
    relayUndo,
    undoRemoveRelay,
    dismissRelayUndo,
    addComment,
    deleteComment,
    setDisplayName,
    commitDisplayName,
    randomizeDisplayName,
    toggleNotifications,
    sendTestNotification,
    createNewList,
    switchToList,
    openSecretInput,
    forgetList,
    addRelayUrl,
    updateRelayUrl,
    removeRelayUrl,
  };
}
