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
  type HistoryState,
  type ListSnapshot,
  type PhotoItem,
  type SectionItem,
  type TaskItem,
} from '../crdt/listDoc';
import { processPhotoFile } from '../media/processPhoto';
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
import { deletePhotoBlobsForList, getPhotoBlob } from '../storage/photoStore';
import { deriveHandleFromId } from '../storage/handles';
import {
  getOrCreateDeviceId,
  getOrCreateDisplayName,
  loadNotificationsEnabled,
  loadRelayUrls,
  loadShakeToUndoEnabled,
  rollDisplayName,
  saveDisplayName,
  saveNotificationsEnabled,
  saveRelayUrls,
  saveShakeToUndoEnabled,
  validateRelayUrl,
} from '../storage/settings';
import {
  isShakeSupported,
  needsMotionPermission,
  requestMotionPermission,
  type MotionPermissionState,
} from './useShakeToUndo';
import { SyncBridge } from '../sync/bridge';
import { NostrRelayTransport } from '../sync/nostrTransport';
import { PhotoSyncManager } from '../sync/photoSync';
import type { RelayStatus } from '../sync/types';
import { createWebRtcTransport } from '../sync/webrtcTransport';

export interface UndoEntry {
  id: string;
  listId: string;
  label: string;
}

export interface RedoToastEntry {
  id: string;
  label: string;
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

export interface PhotoUndoEntry {
  id: string;
  listId: string;
  label: string;
  photo: PhotoItem;
}

export interface RelayUndoEntry {
  id: string;
  label: string;
  url: string;
  index: number;
}

const UNDO_TIMEOUT_MS = 8000;
const REDO_TOAST_TIMEOUT_MS = 5000;

const EMPTY_HISTORY: HistoryState = {
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
};

interface ActiveSession {
  listId: string;
  secret: string;
  listDoc: ListDoc;
  persistence: IndexeddbPersistence;
  nostr: NostrRelayTransport;
  bridge: SyncBridge;
  photoSync: PhotoSyncManager;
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
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [availablePhotoIds, setAvailablePhotoIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [syncingPhotoIds, setSyncingPhotoIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoToast, setRedoToast] = useState<RedoToastEntry | null>(null);
  const [listUndo, setListUndo] = useState<ListUndoEntry | null>(null);
  const [commentUndo, setCommentUndo] = useState<CommentUndoEntry | null>(null);
  const [photoUndo, setPhotoUndo] = useState<PhotoUndoEntry | null>(null);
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
  const [shakeToUndoEnabled, setShakeToUndoEnabledState] = useState<boolean>(() =>
    loadShakeToUndoEnabled(isShakeSupported() && !needsMotionPermission()),
  );
  const [motionPermission, setMotionPermission] = useState<MotionPermissionState>(() =>
    !isShakeSupported()
      ? 'unsupported'
      : needsMotionPermission()
        ? 'prompt'
        : 'granted',
  );

  const sessionRef = useRef<ActiveSession | null>(null);
  const relayUrlsRef = useRef<string[]>(relayUrls);
  const deviceIdRef = useRef<string>(deviceId);
  const displayNameRef = useRef<string>(displayName);
  const notificationsEnabledRef = useRef<boolean>(notificationsEnabled);
  const shakeToUndoEnabledRef = useRef<boolean>(shakeToUndoEnabled);
  const prevSnapshotRef = useRef<ListSnapshot | null>(null);
  const undoStackRef = useRef<UndoEntry[]>(undoStack);
  const listUndoRef = useRef<ListUndoEntry | null>(listUndo);
  const commentUndoRef = useRef<CommentUndoEntry | null>(commentUndo);
  const photoUndoRef = useRef<PhotoUndoEntry | null>(photoUndo);
  const relayUndoRef = useRef<RelayUndoEntry | null>(relayUndo);
  const photoUrlsRef = useRef<Record<string, string>>({});
  const sessionOpenedAtRef = useRef<number>(0);
  const openVersionRef = useRef<number>(0);
  const pendingOpenListIdRef = useRef<string | null>(null);
  const activeSecretRef = useRef<string>('');

  relayUrlsRef.current = relayUrls;
  displayNameRef.current = displayName;
  notificationsEnabledRef.current = notificationsEnabled;
  shakeToUndoEnabledRef.current = shakeToUndoEnabled;
  undoStackRef.current = undoStack;
  listUndoRef.current = listUndo;
  commentUndoRef.current = commentUndo;
  photoUndoRef.current = photoUndo;
  relayUndoRef.current = relayUndo;

  useEffect(() => {
    if (undoStack.length === 0) return;
    const timer = setTimeout(() => {
      setUndoStack([]);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [undoStack]);

  useEffect(() => {
    if (!redoToast) return;
    const timer = setTimeout(() => {
      setRedoToast(null);
    }, REDO_TOAST_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [redoToast]);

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
    if (!photoUndo) return;
    const timer = setTimeout(() => {
      setPhotoUndo(null);
    }, UNDO_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [photoUndo]);

  useEffect(() => {
    let cancelled = false;
    const neededIds = new Set(
      photos.filter((p) => availablePhotoIds.has(p.id)).map((p) => p.id),
    );

    // Revoke URLs for photos no longer present or available
    let changed = false;
    const nextUrls: Record<string, string> = {};
    for (const [id, url] of Object.entries(photoUrlsRef.current)) {
      if (neededIds.has(id)) {
        nextUrls[id] = url;
      } else {
        URL.revokeObjectURL(url);
        changed = true;
      }
    }
    if (changed) {
      photoUrlsRef.current = nextUrls;
      setPhotoUrls(nextUrls);
    }

    const toLoad = Array.from(neededIds).filter((id) => !photoUrlsRef.current[id]);
    if (toLoad.length === 0) return;

    void Promise.all(
      toLoad.map(async (id) => {
        try {
          const record = await getPhotoBlob(id);
          if (!record) return null;
          const blob = new Blob([record.data], { type: record.mimeType });
          const url = URL.createObjectURL(blob);
          return { id, url };
        } catch {
          return null;
        }
      }),
    ).then((loaded) => {
      if (cancelled) {
        for (const item of loaded) {
          if (item) URL.revokeObjectURL(item.url);
        }
        return;
      }
      const additions: Record<string, string> = {};
      let hasNew = false;
      for (const item of loaded) {
        if (!item) continue;
        if (photoUrlsRef.current[item.id]) {
          URL.revokeObjectURL(item.url);
        } else {
          additions[item.id] = item.url;
          hasNew = true;
        }
      }
      if (hasNew) {
        const merged = { ...photoUrlsRef.current, ...additions };
        photoUrlsRef.current = merged;
        setPhotoUrls(merged);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [photos, availablePhotoIds]);

  useEffect(() => {
    return () => {
      for (const url of Object.values(photoUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      photoUrlsRef.current = {};
    };
  }, []);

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
      activeSecretRef.current = secret;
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
      const photoSync = new PhotoSyncManager(keys.listId, listDoc, webrtc);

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
        setPhotos(snap.photos);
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
      const unsubHistory = listDoc.onHistoryChange((nextHistory) => {
        if (version === openVersionRef.current) {
          setHistory(nextHistory);
        }
      });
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
      const unsubPhotoSync = photoSync.onChange((state) => {
        if (version === openVersionRef.current) {
          setAvailablePhotoIds(state.availableIds);
          setSyncingPhotoIds(state.syncingIds);
        }
      });

      setActiveListId(keys.listId);
      setActiveSecret(secret);
      setHistory(EMPTY_HISTORY);
      setUndoStack([]);
      setRedoToast(null);
      setCommentUndo(null);
      setPhotoUndo(null);
      setPeerCount(webrtc.getPeerCount());
      setRelayStatuses(nostr.getStatuses());
      setTitleState(listDoc.getTitle());
      setSections(listDoc.getSections());
      setTasks(listDoc.getTasks());
      setComments(listDoc.getComments());
      setPhotos(listDoc.getPhotos());
      const initialPhotoState = photoSync.getState();
      setAvailablePhotoIds(initialPhotoState.availableIds);
      setSyncingPhotoIds(initialPhotoState.syncingIds);

      const existingEntry = await getListById(keys.listId);
      if (version !== openVersionRef.current) {
        unsubDoc();
        unsubHistory();
        unsubPeerCount();
        unsubRelayStatus();
        unsubPhotoSync();
        photoSync.destroy();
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
        unsubHistory();
        unsubPeerCount();
        unsubRelayStatus();
        unsubPhotoSync();
        photoSync.destroy();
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
        photoSync.requestMissingPhotos();
      };
      persistence.once('synced', handleSynced);

      sessionRef.current = {
        listId: keys.listId,
        secret,
        listDoc,
        persistence,
        nostr,
        bridge,
        photoSync,
        cleanup: () => {
          unsubDoc();
          unsubHistory();
          unsubPeerCount();
          unsubRelayStatus();
          unsubPhotoSync();
          photoSync.destroy();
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

  const clearTransientToasts = useCallback(() => {
    if (undoStackRef.current.length > 0) {
      setUndoStack([]);
    }
    setRedoToast(null);
  }, []);

  // Actions
  const setTitle = useCallback(
    (nextTitle: string) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.setTitle(nextTitle);
    },
    [clearTransientToasts],
  );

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
      clearTransientToasts();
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
    [clearTransientToasts, resolveAuthorIdentity],
  );

  const addTasks = useCallback(
    (items: ReadonlyArray<ParsedTaskInput>, defaultSectionId?: string | null) => {
      clearTransientToasts();
      const identity = resolveAuthorIdentity();
      sessionRef.current?.listDoc.addTasks(items, {
        defaultSectionId: defaultSectionId ?? null,
        ...identity,
      });
    },
    [clearTransientToasts, resolveAuthorIdentity],
  );

  const addSection = useCallback(
    (sectionTitle: string): SectionItem | null => {
      clearTransientToasts();
      return sessionRef.current?.listDoc.addSection(sectionTitle) ?? null;
    },
    [clearTransientToasts],
  );

  const renameSection = useCallback(
    (id: string, nextTitle: string) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.renameSection(id, nextTitle);
    },
    [clearTransientToasts],
  );

  const moveSection = useCallback(
    (id: string, direction: 'up' | 'down') => {
      clearTransientToasts();
      sessionRef.current?.listDoc.moveSection(id, direction);
    },
    [clearTransientToasts],
  );

  const moveSectionToIndex = useCallback(
    (id: string, targetIndex: number) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.moveSectionToIndex(id, targetIndex);
    },
    [clearTransientToasts],
  );

  const deleteSection = useCallback((id: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.deleteSectionWithSnapshot(id);
    if (snap) {
      setRedoToast(null);
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label: `Deleted section "${snap.section.title}"`,
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const setTaskSection = useCallback(
    (taskId: string, sectionId: string | null) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.setTaskSection(taskId, sectionId);
    },
    [clearTransientToasts],
  );

  const moveTask = useCallback(
    (taskId: string, targetSectionId: string | null, targetIndex?: number) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.moveTask(taskId, targetSectionId, targetIndex);
    },
    [clearTransientToasts],
  );

  const toggleTask = useCallback(
    (id: string) => {
      clearTransientToasts();
      sessionRef.current?.listDoc.toggleTask(id);
    },
    [clearTransientToasts],
  );

  const renameTask = useCallback(
    (id: string, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      if (!trimmed) return;
      clearTransientToasts();
      sessionRef.current?.listDoc.renameTask(id, trimmed);
    },
    [clearTransientToasts],
  );

  const deleteTask = useCallback((id: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.deleteTaskWithSnapshot(id);
    if (snap && snap.tasks.length > 0) {
      setRedoToast(null);
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label: `Deleted "${snap.tasks[0].title}"`,
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const clearCompleted = useCallback((sectionId?: string | null) => {
    const session = sessionRef.current;
    if (!session) return;
    const snap = session.listDoc.clearCompletedWithSnapshot(sectionId);
    if (snap && snap.tasks.length > 0) {
      setRedoToast(null);
      const count = snap.tasks.length;
      const entry: UndoEntry = {
        id: crypto.randomUUID(),
        listId: session.listId,
        label:
          count === 1
            ? 'Cleared 1 completed item'
            : `Cleared ${count} completed items`,
      };
      setUndoStack((prev) => [...prev.slice(-9), entry]);
    }
  }, []);

  const undo = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const result = session.listDoc.undo();
    if (!result.undone) return;

    const currentStack = undoStackRef.current;
    if (currentStack.length > 0) {
      const remaining = currentStack.slice(0, -1);
      setUndoStack(remaining);
      if (remaining.length > 0) {
        setRedoToast(null);
        return;
      }
    }

    setRedoToast({
      id: crypto.randomUUID(),
      label: result.label ? `Undid: ${result.label}` : 'Undid last change',
    });
  }, []);

  const redo = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const result = session.listDoc.redo();
    if (!result.redone) return;
    setRedoToast(null);
    setUndoStack([]);
  }, []);

  const dismissUndo = useCallback(() => {
    setUndoStack([]);
  }, []);

  const dismissRedoToast = useCallback(() => {
    setRedoToast(null);
  }, []);

  const addComment = useCallback(
    (taskId: string, body: string) => {
      clearTransientToasts();
      const identity = resolveAuthorIdentity();
      sessionRef.current?.listDoc.addComment(taskId, body, identity);
    },
    [clearTransientToasts, resolveAuthorIdentity],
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
    const session = sessionRef.current;
    if (session?.listId === latest.listId) {
      if (session.listDoc.getHistoryState().undoLabel === 'Deleted comment') {
        session.listDoc.undo();
      } else {
        session.listDoc.restoreComment(latest.comment);
      }
    }
    setCommentUndo(null);
  }, []);

  const dismissCommentUndo = useCallback(() => {
    setCommentUndo(null);
  }, []);

  const addPhoto = useCallback(
    async (
      taskId: string,
      file: Blob,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const session = sessionRef.current;
      if (!session) {
        return { ok: false, error: 'List is not ready yet.' };
      }
      const processed = await processPhotoFile(file);
      if (!processed.ok) {
        return processed;
      }
      const activeSession = sessionRef.current;
      if (!activeSession || activeSession.listId !== session.listId) {
        return { ok: false, error: 'List changed while adding photo.' };
      }
      clearTransientToasts();
      const identity = resolveAuthorIdentity();
      const photoId = crypto.randomUUID();
      await activeSession.photoSync.saveAndBroadcastPhoto(
        photoId,
        processed.photo.mimeType,
        processed.photo.bytes,
      );
      activeSession.listDoc.addPhoto(taskId, {
        id: photoId,
        mimeType: processed.photo.mimeType,
        width: processed.photo.width,
        height: processed.photo.height,
        size: processed.photo.size,
        ...identity,
      });
      return { ok: true };
    },
    [clearTransientToasts, resolveAuthorIdentity],
  );

  const deletePhoto = useCallback((photoId: string) => {
    const session = sessionRef.current;
    if (!session) return;
    const existing = session.listDoc.getPhotos().find((p) => p.id === photoId);
    if (!existing) return;
    if (session.listDoc.deletePhoto(photoId)) {
      setPhotoUndo({
        id: crypto.randomUUID(),
        listId: session.listId,
        label: 'Deleted photo',
        photo: existing,
      });
    }
  }, []);

  const undoDeletePhoto = useCallback(() => {
    const latest = photoUndoRef.current;
    if (!latest) return;
    const session = sessionRef.current;
    if (session?.listId === latest.listId) {
      if (session.listDoc.getHistoryState().undoLabel === 'Deleted photo') {
        session.listDoc.undo();
      } else {
        session.listDoc.restorePhoto(latest.photo);
      }
    }
    setPhotoUndo(null);
  }, []);

  const dismissPhotoUndo = useCallback(() => {
    setPhotoUndo(null);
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

  const toggleShakeToUndo = useCallback(async () => {
    if (shakeToUndoEnabledRef.current) {
      setShakeToUndoEnabledState(false);
      saveShakeToUndoEnabled(false);
      return;
    }
    const perm = await requestMotionPermission();
    setMotionPermission(perm);
    if (perm === 'granted') {
      setShakeToUndoEnabledState(true);
      saveShakeToUndoEnabled(true);
    } else {
      setShakeToUndoEnabledState(false);
      saveShakeToUndoEnabled(false);
    }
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
      if (entry.secret === activeSecretRef.current) return;
      pendingOpenListIdRef.current = entry.id;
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
        pendingOpenListIdRef.current = restored.id;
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
      await deletePhotoBlobsForList(id);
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
    photos,
    availablePhotoIds,
    syncingPhotoIds,
    photoUrls,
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
    shakeSupported: isShakeSupported(),
    shakeToUndoEnabled,
    motionPermission,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undoLabel: history.undoLabel,
    redoLabel: history.redoLabel,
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
    redoToast,
    undo,
    redo,
    undoDelete: undo,
    dismissUndo,
    dismissRedoToast,
    listUndo,
    restoreList,
    undoRemoveList,
    dismissListUndo,
    permanentlyDeleteList,
    commentUndo,
    undoDeleteComment,
    dismissCommentUndo,
    photoUndo,
    undoDeletePhoto,
    dismissPhotoUndo,
    relayUndo,
    undoRemoveRelay,
    dismissRelayUndo,
    addComment,
    deleteComment,
    addPhoto,
    deletePhoto,
    setDisplayName,
    commitDisplayName,
    randomizeDisplayName,
    toggleNotifications,
    toggleShakeToUndo,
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
