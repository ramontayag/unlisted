// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListSnapshot } from '../../crdt/listDoc';
import { describeRemoteChanges, showAppNotification } from '../notify';

const baseSnapshot: ListSnapshot = {
  title: 'Groceries',
  sections: [],
  tasks: [
    {
      id: 't1',
      title: 'Oat milk',
      completed: false,
      sectionId: null,
      createdAt: 1000,
      updatedAt: 1000,
    },
  ],
  comments: [],
  photos: [],
};

describe('describeRemoteChanges', () => {
  it('returns null when nothing relevant changed or only own device commented', () => {
    expect(describeRemoteChanges(baseSnapshot, baseSnapshot, 'dev-self', 'list-1')).toBeNull();

    const withOwnComment: ListSnapshot = {
      ...baseSnapshot,
      comments: [
        {
          id: 'c1',
          taskId: 't1',
          body: 'Note to self',
          author: 'Ramon',
          deviceId: 'dev-self',
          createdAt: 2000,
        },
      ],
    };
    expect(describeRemoteChanges(baseSnapshot, withOwnComment, 'dev-self', 'list-1')).toBeNull();
  });

  it('describes a single remote comment with or without an author name', () => {
    const named: ListSnapshot = {
      ...baseSnapshot,
      comments: [
        {
          id: 'c1',
          taskId: 't1',
          body: 'Get barista edition',
          author: 'Maya',
          deviceId: 'dev-maya',
          createdAt: 2000,
        },
      ],
    };
    expect(describeRemoteChanges(baseSnapshot, named, 'dev-self', 'list-1')).toEqual({
      title: 'Maya commented',
      body: 'Oat milk: Get barista edition',
      tag: 'unlisted-list-1',
    });

    const anon: ListSnapshot = {
      ...baseSnapshot,
      comments: [
        {
          id: 'c2',
          taskId: 't1',
          body: 'Check expiry date',
          author: '',
          deviceId: 'dev-peer',
          createdAt: 2000,
        },
      ],
    };
    expect(describeRemoteChanges(baseSnapshot, anon, 'dev-self', 'list-1')).toEqual({
      title: 'New comment · Groceries',
      body: 'Oat milk: Check expiry date',
      tag: 'unlisted-list-1',
    });
  });

  it('describes a single added task, completed task, or multiple updates', () => {
    const added: ListSnapshot = {
      ...baseSnapshot,
      tasks: [
        ...baseSnapshot.tasks,
        { id: 't2', title: 'Coffee beans', completed: false, sectionId: null, createdAt: 2000, updatedAt: 2000 },
      ],
    };
    expect(describeRemoteChanges(baseSnapshot, added, 'dev-self', 'list-1')).toEqual({
      title: 'Groceries',
      body: 'Added "Coffee beans"',
      tag: 'unlisted-list-1',
    });

    const completed: ListSnapshot = {
      ...baseSnapshot,
      tasks: [{ ...baseSnapshot.tasks[0], completed: true, updatedAt: 2000 }],
    };
    expect(describeRemoteChanges(baseSnapshot, completed, 'dev-self', 'list-1')).toEqual({
      title: 'Groceries',
      body: 'Completed "Oat milk"',
      tag: 'unlisted-list-1',
    });

    const batched: ListSnapshot = {
      title: 'Groceries',
      sections: [],
      tasks: [
        { ...baseSnapshot.tasks[0], completed: true, updatedAt: 2000 },
        { id: 't2', title: 'Coffee beans', completed: false, sectionId: null, createdAt: 2000, updatedAt: 2000 },
      ],
      comments: [
        {
          id: 'c1',
          taskId: 't1',
          body: 'Got it',
          author: 'Sam',
          deviceId: 'dev-sam',
          createdAt: 2000,
        },
      ],
      photos: [],
    };
    expect(describeRemoteChanges(baseSnapshot, batched, 'dev-self', 'list-1')).toEqual({
      title: 'Groceries',
      body: '3 new updates',
      tag: 'unlisted-list-1',
    });
  });
});

describe('showAppNotification', () => {
  const originalNotification = globalThis.Notification;
  const originalSw = navigator.serviceWorker;

  afterEach(() => {
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: originalNotification,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: originalSw,
    });
  });

  it('uses serviceWorker registration showNotification when available', async () => {
    const showNotification = vi.fn(async () => {});
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: { permission: 'granted' },
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: {
        controller: {},
        ready: Promise.resolve({ showNotification }),
      },
    });

    const ok = await showAppNotification({
      title: 'Groceries',
      body: 'Added "Milk"',
      tag: 'unlisted-1',
      url: 'https://unlisted.example/#abc',
    });

    expect(ok).toBe(true);
    expect(showNotification).toHaveBeenCalledWith(
      'Groceries',
      expect.objectContaining({
        body: 'Added "Milk"',
        tag: 'unlisted-1',
        icon: '/icon-192.png',
        data: { url: 'https://unlisted.example/#abc' },
      }),
    );
  });

  it('falls back to new Notification when no service worker controller is active', async () => {
    const ctorSpy = vi.fn();
    class FakeNotification {
      static permission: NotificationPermission = 'granted';
      constructor(title: string, options?: NotificationOptions) {
        ctorSpy(title, options);
      }
    }
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: FakeNotification,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    const ok = await showAppNotification({
      title: 'Unlisted',
      body: 'Test notification',
      tag: 'test',
    });
    expect(ok).toBe(true);
    expect(ctorSpy).toHaveBeenCalledTimes(1);
  });

  it('returns false when permission is not granted or Notification is unsupported', async () => {
    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: { permission: 'denied' },
    });
    expect(await showAppNotification({ title: 'A', body: 'B' })).toBe(false);

    Object.defineProperty(globalThis, 'Notification', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    expect(await showAppNotification({ title: 'A', body: 'B' })).toBe(false);
  });
});
