import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ListDoc } from '../listDoc';

describe('ListDoc CRDT model', () => {
  it('stores title in root Y.Map("meta") and tasks as nested Y.Maps in Y.Map("tasks")', () => {
    const list = new ListDoc();
    list.setTitle('Weekly Groceries');
    const created = list.addTask('Buy oat milk', 't1');

    expect(list.doc.getMap('meta').get('title')).toBe('Weekly Groceries');
    const rawTasks = list.doc.getMap<Y.Map<unknown>>('tasks');
    const rawTask = rawTasks.get('t1');
    expect(rawTask).toBeInstanceOf(Y.Map);
    expect(rawTask?.get('title')).toBe('Buy oat milk');
    expect(rawTask?.get('completed')).toBe(false);
    expect(rawTask?.get('createdAt')).toBe(created.createdAt);
    expect(rawTask?.get('updatedAt')).toBe(created.updatedAt);

    expect(list.getTitle()).toBe('Weekly Groceries');
    expect(list.getTasks()).toEqual([created]);
  });

  it('defaults title to "Untitled list" when unset', () => {
    const list = new ListDoc();
    expect(list.getTitle()).toBe('Untitled list');
  });

  it('emits origin === null for all local mutations', () => {
    const list = new ListDoc();
    const origins: unknown[] = [];
    list.doc.on('update', (_update, origin) => {
      origins.push(origin);
    });

    list.setTitle('Chores');
    const task = list.addTask('Water plants', 't1');
    list.renameTask(task.id, 'Water patio plants');
    list.toggleTask(task.id);
    list.setTaskCompleted(task.id, false);
    list.setTaskCompleted(task.id, true);
    list.clearCompleted();
    list.addTask('Take out recycling', 't2');
    list.deleteTask('t2');

    expect(origins.length).toBeGreaterThanOrEqual(8);
    expect(origins.every((o) => o === null)).toBe(true);
  });

  it('merges concurrent offline rename, toggle, and additions without losing any edit', () => {
    const seed = new ListDoc();
    seed.setTitle('Groceries');
    seed.addTask('Milk', 't1');
    const baseUpdate = Y.encodeStateAsUpdate(seed.doc);

    const deviceA = new ListDoc();
    const deviceB = new ListDoc();
    Y.applyUpdate(deviceA.doc, baseUpdate, 'nostr');
    Y.applyUpdate(deviceB.doc, baseUpdate, 'nostr');

    // Offline concurrent edits
    deviceA.renameTask('t1', 'Oat milk (barista)');
    deviceA.addTask('Coffee beans', 't2');

    deviceB.toggleTask('t1');
    deviceB.addTask('Sourdough loaf', 't3');

    // Bidirectional sync
    const updateA = Y.encodeStateAsUpdate(deviceA.doc);
    const updateB = Y.encodeStateAsUpdate(deviceB.doc);
    Y.applyUpdate(deviceA.doc, updateB, 'webrtc');
    Y.applyUpdate(deviceB.doc, updateA, 'webrtc');

    for (const d of [deviceA, deviceB]) {
      const tasks = d.getTasks();
      expect(tasks.map((t) => t.id).sort()).toEqual(['t1', 't2', 't3']);
      const t1 = tasks.find((t) => t.id === 't1')!;
      expect(t1.title).toBe('Oat milk (barista)');
      expect(t1.completed).toBe(true);
      expect(tasks.find((t) => t.id === 't2')?.title).toBe('Coffee beans');
      expect(tasks.find((t) => t.id === 't3')?.title).toBe('Sourdough loaf');
    }
  });

  it('converges identically across 3-way offline edits applied in any order (commutative & idempotent)', () => {
    const dA = new ListDoc();
    const dB = new ListDoc();
    const dC = new ListDoc();

    dA.setTitle('Toolbox');
    dA.addTask('Hammer', 't1');
    const seed = Y.encodeStateAsUpdate(dA.doc);
    Y.applyUpdate(dB.doc, seed);
    Y.applyUpdate(dC.doc, seed);

    dA.addTask('Wrench', 't2');
    dB.toggleTask('t1');
    dC.renameTask('t1', 'Claw hammer');
    dC.addTask('Level', 't3');

    const uA = Y.encodeStateAsUpdate(dA.doc);
    const uB = Y.encodeStateAsUpdate(dB.doc);
    const uC = Y.encodeStateAsUpdate(dC.doc);

    const peer1 = new ListDoc();
    Y.applyUpdate(peer1.doc, uA);
    Y.applyUpdate(peer1.doc, uB);
    Y.applyUpdate(peer1.doc, uC);

    const peer2 = new ListDoc();
    Y.applyUpdate(peer2.doc, uC);
    Y.applyUpdate(peer2.doc, uA);
    Y.applyUpdate(peer2.doc, uB);
    // Re-apply duplicate update to confirm idempotency
    Y.applyUpdate(peer2.doc, uB);

    expect(peer1.getSnapshot()).toEqual(peer2.getSnapshot());
    expect(peer1.getTitle()).toBe('Toolbox');
    expect(peer1.getTasks().map((t) => t.id).sort()).toEqual(['t1', 't2', 't3']);
    const t1 = peer1.getTasks().find((t) => t.id === 't1')!;
    expect(t1.title).toBe('Claw hammer');
    expect(t1.completed).toBe(true);
  });

  it('handles clearCompleted, deleteTask, and subscribe notifications cleanly', () => {
    const list = new ListDoc();
    let notifications = 0;
    const unsubscribe = list.subscribe(() => {
      notifications += 1;
    });

    list.addTask('One', '1');
    list.addTask('Two', '2');
    list.addTask('Three', '3');
    expect(list.toggleTask('1')).toBe(true);
    expect(list.toggleTask('3')).toBe(true);
    expect(list.toggleTask('missing')).toBe(false);
    expect(list.renameTask('missing', 'nope')).toBe(false);
    expect(list.deleteTask('missing')).toBe(false);

    expect(list.clearCompleted()).toBe(2);
    expect(list.getTasks().map((t) => t.id)).toEqual(['2']);
    expect(notifications).toBeGreaterThanOrEqual(6);

    const before = notifications;
    unsubscribe();
    list.addTask('Four', '4');
    expect(notifications).toBe(before);
  });
});
