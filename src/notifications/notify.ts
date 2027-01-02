import type { ListSnapshot } from '../crdt/listDoc';

export interface NotificationSummary {
  title: string;
  body: string;
  tag: string;
}

export interface ShowNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined';
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isNotificationSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return getNotificationPermission();
  }
}

export function describeRemoteChanges(
  prev: ListSnapshot,
  next: ListSnapshot,
  ownDeviceId: string,
  listId: string,
): NotificationSummary | null {
  const prevTasks = new Map(prev.tasks.map((t) => [t.id, t]));
  const prevCommentIds = new Set(prev.comments.map((c) => c.id));
  const prevPhotoIds = new Set((prev.photos ?? []).map((p) => p.id));
  const nextTasks = new Map(next.tasks.map((t) => [t.id, t]));

  const addedTasks = next.tasks.filter((t) => !prevTasks.has(t.id));
  const completedTasks = next.tasks.filter((t) => {
    const before = prevTasks.get(t.id);
    return before !== undefined && !before.completed && t.completed;
  });
  const newRemoteComments = next.comments.filter(
    (c) => !prevCommentIds.has(c.id) && c.deviceId !== ownDeviceId,
  );
  const newRemotePhotos = (next.photos ?? []).filter(
    (p) => !prevPhotoIds.has(p.id) && p.deviceId !== ownDeviceId,
  );

  const total =
    addedTasks.length +
    completedTasks.length +
    newRemoteComments.length +
    newRemotePhotos.length;
  if (total === 0) return null;

  const listTitle = next.title || 'Unlisted';
  const tag = `unlisted-${listId}`;

  if (total > 1) {
    return {
      title: listTitle,
      body: `${total} new updates`,
      tag,
    };
  }

  if (newRemoteComments.length === 1) {
    const comment = newRemoteComments[0];
    const taskTitle = nextTasks.get(comment.taskId)?.title ?? 'Item';
    const title = comment.author
      ? `${comment.author} commented`
      : `New comment · ${listTitle}`;
    return {
      title,
      body: `${taskTitle}: ${comment.body}`,
      tag,
    };
  }

  if (newRemotePhotos.length === 1) {
    const photo = newRemotePhotos[0];
    const taskTitle = nextTasks.get(photo.taskId)?.title ?? 'Item';
    const title = photo.author
      ? `${photo.author} added a photo`
      : `New photo · ${listTitle}`;
    return {
      title,
      body: taskTitle,
      tag,
    };
  }

  if (addedTasks.length === 1) {
    return {
      title: listTitle,
      body: `Added "${addedTasks[0].title}"`,
      tag,
    };
  }

  return {
    title: listTitle,
    body: `Completed "${completedTasks[0].title}"`,
    tag,
  };
}

async function getSwRegistrationWithTimeout(
  timeoutMs = 400,
): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !navigator.serviceWorker
  ) {
    return null;
  }
  try {
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), timeoutMs);
    });
    const reg = await Promise.race([navigator.serviceWorker.ready, timeout]);
    return reg ?? null;
  } catch {
    return null;
  }
}

export async function showAppNotification(
  payload: ShowNotificationPayload,
): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const baseUrl = import.meta.env.BASE_URL || '/';
  const iconUrl = `${baseUrl}icon-192.png`;

  const options: NotificationOptions = {
    body: payload.body,
    tag: payload.tag,
    icon: iconUrl,
    badge: iconUrl,
    data: { url: payload.url ?? (typeof window !== 'undefined' ? window.location.href : baseUrl) },
  };

  const registration = await getSwRegistrationWithTimeout(400);
  if (registration && typeof registration.showNotification === 'function') {
    try {
      await registration.showNotification(payload.title, options);
      return true;
    } catch {
      // Fall through to window Notification fallback
    }
  }

  try {
    new Notification(payload.title, options);
    return true;
  } catch {
    return false;
  }
}
