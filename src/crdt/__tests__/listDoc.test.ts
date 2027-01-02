import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { deriveHandleFromId } from '../../storage/handles';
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

  it('stores comments in root Y.Map("comments") and emits origin === null on local writes', () => {
    const list = new ListDoc();
    list.addTask('Oat milk', 't1');

    const origins: unknown[] = [];
    list.doc.on('update', (_u, origin) => origins.push(origin));

    const comment = list.addComment('t1', 'Get the barista edition', {
      author: 'Maya',
      deviceId: 'dev-maya',
      id: 'c1',
    });

    expect(comment).not.toBeNull();
    const rawComments = list.doc.getMap<Y.Map<unknown>>('comments');
    const raw = rawComments.get('c1');
    expect(raw).toBeInstanceOf(Y.Map);
    expect(raw?.get('taskId')).toBe('t1');
    expect(raw?.get('body')).toBe('Get the barista edition');
    expect(raw?.get('author')).toBe('Maya');
    expect(raw?.get('deviceId')).toBe('dev-maya');
    expect(raw?.get('createdAt')).toBe(comment?.createdAt);
    expect(origins).toEqual([null]);

    // Empty body or missing task returns null
    expect(list.addComment('t1', '   ')).toBeNull();
    expect(list.addComment('missing', 'hello')).toBeNull();

    expect(list.getCommentsForTask('t1')).toEqual([comment]);
  });

  it('merges concurrent offline first comments on the same task without overwriting', () => {
    const seed = new ListDoc();
    seed.addTask('Oat milk', 't1');
    const baseUpdate = Y.encodeStateAsUpdate(seed.doc);

    const deviceA = new ListDoc();
    const deviceB = new ListDoc();
    Y.applyUpdate(deviceA.doc, baseUpdate, 'nostr');
    Y.applyUpdate(deviceB.doc, baseUpdate, 'nostr');

    // Both devices concurrently add the very first comment on t1 offline
    deviceA.addComment('t1', 'Check Costco first', {
      author: 'Sam',
      deviceId: 'sam',
      id: 'c-a',
    });
    deviceB.addComment('t1', 'Two cartons please', {
      author: 'Maya',
      deviceId: 'maya',
      id: 'c-b',
    });

    const uA = Y.encodeStateAsUpdate(deviceA.doc);
    const uB = Y.encodeStateAsUpdate(deviceB.doc);
    Y.applyUpdate(deviceA.doc, uB, 'webrtc');
    Y.applyUpdate(deviceB.doc, uA, 'webrtc');

    const commentsA = deviceA.getCommentsForTask('t1');
    const commentsB = deviceB.getCommentsForTask('t1');
    expect(commentsA).toEqual(commentsB);
    expect(commentsA.map((c) => c.id).sort()).toEqual(['c-a', 'c-b']);
  });

  it('deletes individual comments and cleans up comments when tasks are deleted or cleared', () => {
    const list = new ListDoc();
    list.addTask('Milk', 't1');
    list.addTask('Bread', 't2');
    list.addComment('t1', 'First', { id: 'c1' });
    list.addComment('t1', 'Second', { id: 'c2' });
    list.addComment('t2', 'Sourdough', { id: 'c3' });

    expect(list.deleteComment('c1')).toBe(true);
    expect(list.deleteComment('missing')).toBe(false);
    expect(list.getCommentsForTask('t1').map((c) => c.id)).toEqual(['c2']);

    list.deleteTask('t1');
    expect(list.getCommentsForTask('t1')).toEqual([]);
    expect(list.doc.getMap('comments').has('c2')).toBe(false);

    list.toggleTask('t2');
    expect(list.clearCompleted()).toBe(1);
    expect(list.getComments()).toEqual([]);
    expect(list.doc.getMap('comments').has('c3')).toBe(false);
  });

  it('populates Y.Map("authors") and falls back to derived handle when author is omitted', () => {
    const list = new ListDoc();
    list.addTask('Coffee', 't1');

    const expected = deriveHandleFromId('dev-rabbit');
    const comment = list.addComment('t1', 'Whole bean', {
      deviceId: 'dev-rabbit',
      id: 'c1',
    });

    expect(comment?.author).toBe(expected);
    expect(list.doc.getMap('authors').get('dev-rabbit')).toBe(expected);
    expect(list.getCommentsForTask('t1')[0]?.author).toBe(expected);
  });

  it('updates Y.Map("authors") only after participation and syncs renames across peers', () => {
    const deviceA = new ListDoc();
    const deviceB = new ListDoc();
    deviceA.addTask('Milk', 't1');

    const origins: unknown[] = [];
    deviceA.doc.on('update', (_u, origin) => origins.push(origin));

    // No-op when dev-a has never commented on this list
    expect(deviceA.setAuthorName('dev-a', 'Maya')).toBe(false);
    expect(origins).toEqual([]);
    expect(deviceA.doc.getMap('authors').has('dev-a')).toBe(false);

    deviceA.addComment('t1', 'Oat please', {
      author: 'risky-rabbit',
      deviceId: 'dev-a',
      id: 'c1',
    });
    expect(origins).toEqual([null]);

    // Sync initial state to deviceB
    Y.applyUpdate(deviceB.doc, Y.encodeStateAsUpdate(deviceA.doc), 'webrtc');
    expect(deviceB.getCommentsForTask('t1')[0]?.author).toBe('risky-rabbit');

    // No-op when name is unchanged
    expect(deviceA.setAuthorName('dev-a', 'risky-rabbit')).toBe(false);
    expect(origins).toEqual([null]);

    // Rename propagates to existing comment locally and on peer B
    expect(deviceA.setAuthorName('dev-a', 'Maya')).toBe(true);
    expect(origins).toEqual([null, null]);
    expect(deviceA.getCommentsForTask('t1')[0]?.author).toBe('Maya');

    Y.applyUpdate(deviceB.doc, Y.encodeStateAsUpdate(deviceA.doc), 'webrtc');
    expect(deviceB.getCommentsForTask('t1')[0]?.author).toBe('Maya');
  });

  it('resolves distinct handles for legacy comments with empty author and different deviceIds', () => {
    const list = new ListDoc();
    list.addTask('Bread', 't1');

    list.doc.transact(() => {
      const c1 = new Y.Map<unknown>();
      c1.set('taskId', 't1');
      c1.set('body', 'Sourdough');
      c1.set('author', '');
      c1.set('deviceId', 'legacy-dev-1');
      c1.set('createdAt', 100);
      list.comments.set('c1', c1);

      const c2 = new Y.Map<unknown>();
      c2.set('taskId', 't1');
      c2.set('body', 'Baguette');
      c2.set('author', '');
      c2.set('deviceId', 'legacy-dev-2');
      c2.set('createdAt', 200);
      list.comments.set('c2', c2);
    }, null);

    const comments = list.getCommentsForTask('t1');
    expect(comments[0]?.author).toBe(deriveHandleFromId('legacy-dev-1'));
    expect(comments[1]?.author).toBe(deriveHandleFromId('legacy-dev-2'));
    expect(comments[0]?.author).toMatch(/^[a-z]+-[a-z]+$/);
    expect(comments[1]?.author).toMatch(/^[a-z]+-[a-z]+$/);
    expect(comments[0]?.author).not.toBe(comments[1]?.author);
  });

  it('adds bulk tasks atomically in exact pasted order above existing tasks', () => {
    const list = new ListDoc();
    list.addTask('Older item', 'old-1');

    const origins: unknown[] = [];
    list.doc.on('update', (_u, origin) => origins.push(origin));

    const added = list.addTasks([
      { title: '  First  ', id: 'b1' },
      { title: '   ', id: 'skip' },
      { title: 'Second done', completed: true, id: 'b2' },
      { title: 'Third', id: 'b3' },
    ]);

    expect(added.map((t) => t.id)).toEqual(['b1', 'b2', 'b3']);
    expect(origins).toEqual([null]);

    const all = list.getTasks();
    const active = all.filter((t) => !t.completed);
    const completed = all.filter((t) => t.completed);

    expect(active.map((t) => t.title)).toEqual(['First', 'Third', 'Older item']);
    expect(completed.map((t) => t.title)).toEqual(['Second done']);
  });

  it('creates, renames, reorders, and deletes sections while preserving tasks as ungrouped', () => {
    const list = new ListDoc();
    const produce = list.addSection('Produce', 'sec-p')!;
    const meat = list.addSection('Meat', 'sec-m')!;
    const dairy = list.addSection('Dairy', 'sec-d')!;

    expect(list.getSections().map((s) => s.id)).toEqual(['sec-p', 'sec-m', 'sec-d']);
    expect(list.addSection('   ')).toBeNull();

    // Rename
    expect(list.renameSection(produce.id, 'Veggies')).toBe(true);
    expect(list.getSections()[0]?.title).toBe('Veggies');

    // Reorder
    expect(list.moveSection(dairy.id, 'up')).toBe(true);
    expect(list.getSections().map((s) => s.id)).toEqual(['sec-p', 'sec-d', 'sec-m']);
    expect(list.moveSection(produce.id, 'up')).toBe(false);
    expect(list.moveSection(meat.id, 'down')).toBe(false);

    // Assign task, complete & uncheck retains sectionId
    const chicken = list.addTask('Chicken breast', 't-chicken', { sectionId: meat.id });
    expect(chicken.sectionId).toBe(meat.id);
    list.toggleTask(chicken.id);
    expect(list.getTasks().find((t) => t.id === chicken.id)?.sectionId).toBe(meat.id);
    list.toggleTask(chicken.id);
    expect(list.getTasks().find((t) => t.id === chicken.id)?.sectionId).toBe(meat.id);

    // Delete section keeps task intact and ungrouped
    expect(list.deleteSection(meat.id)).toBe(true);
    expect(list.getSections().map((s) => s.id)).toEqual(['sec-p', 'sec-d']);
    expect(list.getTasks().find((t) => t.id === chicken.id)?.sectionId).toBeNull();
  });

  it('reuses sections case-insensitively during bulk addTasks in a single transaction', () => {
    const list = new ListDoc();
    const existingMeat = list.addSection('Meat', 'sec-m')!;

    const origins: unknown[] = [];
    list.doc.on('update', (_u, origin) => origins.push(origin));

    list.addTasks([
      { title: 'Ribeye', sectionTitle: 'meat', id: 't1' },
      { title: 'Spinach', sectionTitle: 'Produce', id: 't2' },
      { title: 'Carrots', sectionTitle: 'produce', id: 't3' },
    ]);

    expect(origins).toEqual([null]);
    expect(list.getSections().map((s) => s.title)).toEqual(['Meat', 'Produce']);
    const produce = list.findSectionByTitle('PRODUCE')!;
    expect(list.getTasks().find((t) => t.id === 't1')?.sectionId).toBe(existingMeat.id);
    expect(list.getTasks().find((t) => t.id === 't2')?.sectionId).toBe(produce.id);
    expect(list.getTasks().find((t) => t.id === 't3')?.sectionId).toBe(produce.id);
  });

  it('merges concurrent offline section assignment with rename/toggle and section deletion', () => {
    const seed = new ListDoc();
    const meat = seed.addSection('Meat', 'sec-m')!;
    seed.addTask('Salmon', 't1');
    const base = Y.encodeStateAsUpdate(seed.doc);

    const a = new ListDoc();
    const b = new ListDoc();
    Y.applyUpdate(a.doc, base, 'nostr');
    Y.applyUpdate(b.doc, base, 'nostr');

    a.setTaskSection('t1', meat.id);
    b.renameTask('t1', 'Wild salmon');
    b.toggleTask('t1');

    const uA = Y.encodeStateAsUpdate(a.doc);
    const uB = Y.encodeStateAsUpdate(b.doc);
    Y.applyUpdate(a.doc, uB, 'webrtc');
    Y.applyUpdate(b.doc, uA, 'webrtc');

    for (const d of [a, b]) {
      const t = d.getTasks().find((x) => x.id === 't1')!;
      expect(t.title).toBe('Wild salmon');
      expect(t.completed).toBe(true);
      expect(t.sectionId).toBe(meat.id);
    }

    // Peer B deletes section while Peer A adds a task to it offline
    a.addTask('Turkey', 't2', { sectionId: meat.id });
    b.deleteSection(meat.id);

    const uA2 = Y.encodeStateAsUpdate(a.doc);
    const uB2 = Y.encodeStateAsUpdate(b.doc);
    Y.applyUpdate(a.doc, uB2, 'webrtc');
    Y.applyUpdate(b.doc, uA2, 'webrtc');

    for (const d of [a, b]) {
      expect(d.getSections()).toEqual([]);
      expect(d.getTasks().find((x) => x.id === 't2')?.sectionId).toBeNull();
    }
  });

  it('captures delete snapshots and restores tasks, sections, timestamps, and comments atomically', () => {
    const peerA = new ListDoc();
    const peerB = new ListDoc();
    const meat = peerA.addSection('Meat', 'sec-m')!;
    const steak = peerA.addTask('Ribeye', 't-steak', { sectionId: meat.id });
    peerA.addComment('t-steak', 'Thick cut', {
      author: 'Maya',
      deviceId: 'dev-m',
      id: 'c-steak',
    });

    const origins: unknown[] = [];
    peerA.doc.on('update', (_u, origin) => origins.push(origin));

    const snap = peerA.deleteTaskWithSnapshot('t-steak');
    expect(snap).not.toBeNull();
    expect(snap?.tasks[0]?.id).toBe('t-steak');
    expect(snap?.comments[0]?.id).toBe('c-steak');
    expect(peerA.getTasks()).toEqual([]);
    expect(peerA.getComments()).toEqual([]);
    expect(peerA.deleteTaskWithSnapshot('missing')).toBeNull();

    const originsBeforeRestore = origins.length;
    expect(peerA.restoreDeleted(snap!)).toBe(1);
    expect(origins.slice(originsBeforeRestore)).toEqual([null]);

    expect(peerA.getTasks()[0]).toEqual(steak);
    expect(peerA.getCommentsForTask('t-steak')[0]?.body).toBe('Thick cut');

    Y.applyUpdate(peerB.doc, Y.encodeStateAsUpdate(peerA.doc), 'webrtc');
    expect(peerB.getTasks()[0]).toEqual(steak);
    expect(peerB.getCommentsForTask('t-steak')[0]?.body).toBe('Thick cut');
  });

  it('restores clearCompleted snapshots and resets sectionId if its section was deleted', () => {
    const list = new ListDoc();
    const produce = list.addSection('Produce', 'sec-p')!;
    list.addTask('Apples', 't1', { sectionId: produce.id, completed: true });
    list.addTask('Bananas', 't2', { completed: true });
    list.addTask('Carrots', 't3', { completed: false });
    list.addComment('t1', 'Honeycrisp', { id: 'c1' });

    const snap = list.clearCompletedWithSnapshot();
    expect(snap?.tasks.map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect(snap?.comments.map((c) => c.id)).toEqual(['c1']);
    expect(list.getTasks().map((t) => t.id)).toEqual(['t3']);
    expect(list.clearCompletedWithSnapshot()).toBeNull();

    // Remove Produce before restoring so sectionId safely resets to null
    list.deleteSection(produce.id);
    expect(list.restoreDeleted(snap!)).toBe(2);
    const t1 = list.getTasks().find((t) => t.id === 't1')!;
    expect(t1.completed).toBe(true);
    expect(t1.sectionId).toBeNull();
    expect(list.getCommentsForTask('t1')[0]?.body).toBe('Honeycrisp');
  });

  it('captures section delete snapshots and restores section order and ungrouped task assignments atomically', () => {
    const peerA = new ListDoc();
    const peerB = new ListDoc();
    const produce = peerA.addSection('Produce', 'sec-p')!;
    const meat = peerA.addSection('Meat', 'sec-m')!;
    const dairy = peerA.addSection('Dairy', 'sec-d')!;
    peerA.addTask('Salmon', 't1', { sectionId: meat.id });
    peerA.addTask('Bacon', 't2', { sectionId: meat.id, completed: true });
    peerA.addTask('Turkey', 't3', { sectionId: meat.id });
    peerA.addTask('Milk', 't4', { sectionId: dairy.id });

    const origins: unknown[] = [];
    peerA.doc.on('update', (_u, origin) => origins.push(origin));

    const snap = peerA.deleteSectionWithSnapshot(meat.id);
    expect(snap).not.toBeNull();
    expect(snap?.section).toEqual(meat);
    expect(snap?.taskIds.sort()).toEqual(['t1', 't2', 't3']);
    expect(peerA.getSections().map((s) => s.id)).toEqual([produce.id, dairy.id]);
    expect(peerA.getTasks().find((t) => t.id === 't1')?.sectionId).toBeNull();
    expect(peerA.getTasks().find((t) => t.id === 't2')?.sectionId).toBeNull();
    expect(peerA.deleteSectionWithSnapshot('missing')).toBeNull();

    // Move one task into Dairy and delete another before undoing
    peerA.setTaskSection('t3', dairy.id);
    peerA.deleteTask('t2');

    const originsBeforeRestore = origins.length;
    expect(peerA.restoreDeletedSection(snap!)).toBe(true);
    expect(origins.slice(originsBeforeRestore)).toEqual([null]);

    // Section order is preserved; only still-ungrouped tasks are re-attached
    expect(peerA.getSections().map((s) => s.id)).toEqual([
      produce.id,
      meat.id,
      dairy.id,
    ]);
    expect(peerA.getTasks().find((t) => t.id === 't1')?.sectionId).toBe(meat.id);
    expect(peerA.getTasks().find((t) => t.id === 't3')?.sectionId).toBe(dairy.id);
    expect(peerA.getTasks().find((t) => t.id === 't2')).toBeUndefined();

    // Syncs cleanly to peer
    Y.applyUpdate(peerB.doc, Y.encodeStateAsUpdate(peerA.doc), 'webrtc');
    expect(peerB.getSections().map((s) => s.id)).toEqual([
      produce.id,
      meat.id,
      dairy.id,
    ]);
    expect(peerB.getTasks().find((t) => t.id === 't1')?.sectionId).toBe(meat.id);
  });

  it('reorders active tasks within and across sections using fractional order and rebalances tight gaps', () => {
    const list = new ListDoc();
    const produce = list.addSection('Produce', 'sec-p')!;
    const meat = list.addSection('Meat', 'sec-m')!;

    list.addTasks([
      { title: 'A', id: 'a' },
      { title: 'B', id: 'b' },
      { title: 'C', id: 'c' },
    ]);
    expect(list.getTasks().map((t) => t.id)).toEqual(['a', 'b', 'c']);

    // No-op when dropping at same position
    expect(list.moveTask('b', null, 1)).toBe(false);

    // Move C to top, then A to middle
    expect(list.moveTask('c', null, 0)).toBe(true);
    expect(list.getTasks().map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(list.moveTask('a', null, 2)).toBe(true);
    expect(list.getTasks().map((t) => t.id)).toEqual(['c', 'b', 'a']);

    // Tight gap forces clean rebalancing
    list.tasks.get('c')?.set('order', 1000);
    list.tasks.get('b')?.set('order', 1000.0005);
    list.tasks.get('a')?.set('order', 2000);
    expect(list.moveTask('a', null, 1)).toBe(true);
    expect(list.getTasks().map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(list.getTasks().map((t) => t.order)).toEqual([1000, 2000, 3000]);

    // Move across sections atomically with origin === null
    const origins: unknown[] = [];
    list.doc.on('update', (_u, origin) => origins.push(origin));
    list.addTask('Spinach', 's1', { sectionId: produce.id });
    list.addTask('Carrots', 's2', { sectionId: produce.id });
    origins.length = 0;

    expect(list.moveTask('a', produce.id, 1)).toBe(true);
    expect(origins).toEqual([null]);
    expect(
      list
        .getTasks()
        .filter((t) => t.sectionId === produce.id)
        .map((t) => t.id),
    ).toEqual(['s2', 'a', 's1']);

    // Preserves order through complete/uncheck and delete/restore
    list.toggleTask('a');
    list.toggleTask('a');
    const snap = list.deleteTaskWithSnapshot('a')!;
    list.restoreDeleted(snap);
    expect(
      list
        .getTasks()
        .filter((t) => t.sectionId === produce.id)
        .map((t) => t.id),
    ).toEqual(['s2', 'a', 's1']);

    // Moving to an empty section and ungrouping back to null
    expect(list.moveTask('a', meat.id, 0)).toBe(true);
    expect(list.getTasks().find((t) => t.id === 'a')?.sectionId).toBe(meat.id);
    expect(list.moveTask('a', null, 0)).toBe(true);
    expect(list.getTasks().find((t) => t.id === 'a')?.sectionId).toBeNull();
  });

  it('keeps legacy tasks without order sorted by createdAt desc and normalizes on drag', () => {
    const list = new ListDoc();
    list.doc.transact(() => {
      const make = (id: string, title: string, createdAt: number) => {
        const m = new Y.Map<unknown>();
        m.set('title', title);
        m.set('completed', false);
        m.set('sectionId', null);
        m.set('createdAt', createdAt);
        m.set('updatedAt', createdAt);
        list.tasks.set(id, m);
      };
      make('old', 'Old', 100);
      make('mid', 'Mid', 200);
      make('new', 'New', 300);
    }, null);

    expect(list.getTasks().map((t) => t.id)).toEqual(['new', 'mid', 'old']);

    // Adding a new ordered task puts it at the top above legacy items
    list.addTask('Newest', 'newest');
    expect(list.getTasks().map((t) => t.id)).toEqual(['newest', 'new', 'mid', 'old']);

    // Dragging a legacy task normalizes the bucket so subsequent positions stick
    expect(list.moveTask('old', null, 1)).toBe(true);
    expect(list.getTasks().map((t) => t.id)).toEqual(['newest', 'old', 'new', 'mid']);
    expect(list.getTasks().every((t) => typeof t.order === 'number')).toBe(true);
  });

  it('supports moveSectionToIndex and merges concurrent task reorder with edits', () => {
    const seed = new ListDoc();
    seed.addSection('A', 'sa');
    seed.addSection('B', 'sb');
    seed.addSection('C', 'sc');
    seed.addTasks([
      { title: 'One', id: 't1' },
      { title: 'Two', id: 't2' },
    ]);
    const base = Y.encodeStateAsUpdate(seed.doc);

    const peerA = new ListDoc();
    const peerB = new ListDoc();
    Y.applyUpdate(peerA.doc, base, 'nostr');
    Y.applyUpdate(peerB.doc, base, 'nostr');

    expect(peerA.moveSectionToIndex('sc', 0)).toBe(true);
    expect(peerA.moveSectionToIndex('sc', 0)).toBe(false);
    expect(peerA.moveTask('t2', null, 0)).toBe(true);
    peerB.renameTask('t2', 'Two (edited)');

    const uA = Y.encodeStateAsUpdate(peerA.doc);
    const uB = Y.encodeStateAsUpdate(peerB.doc);
    Y.applyUpdate(peerA.doc, uB, 'webrtc');
    Y.applyUpdate(peerB.doc, uA, 'webrtc');

    for (const d of [peerA, peerB]) {
      expect(d.getSections().map((s) => s.id)).toEqual(['sc', 'sa', 'sb']);
      expect(d.getTasks().map((t) => t.id)).toEqual(['t2', 't1']);
      expect(d.getTasks()[0]?.title).toBe('Two (edited)');
    }
  });

  it('scopes clearCompleted and clearCompletedWithSnapshot to a specific section or ungrouped', () => {
    const list = new ListDoc();
    const produce = list.addSection('Produce', 'sec-p')!;
    const meat = list.addSection('Meat', 'sec-m')!;

    list.addTask('Apples', 't-a', { sectionId: produce.id });
    list.addTask('Spinach', 't-s', { sectionId: produce.id });
    list.addTask('Chicken', 't-c', { sectionId: meat.id });
    list.addTask('Soap', 't-soap', { sectionId: null });
    list.addComment('t-a', 'Honeycrisp', { author: 'Ada', deviceId: 'd1' });

    list.toggleTask('t-a');
    list.toggleTask('t-c');
    list.toggleTask('t-soap');

    // Clear only Produce's completed items
    const produceSnap = list.clearCompletedWithSnapshot(produce.id);
    expect(produceSnap?.tasks.map((t) => t.id)).toEqual(['t-a']);
    expect(produceSnap?.comments.map((c) => c.body)).toEqual(['Honeycrisp']);
    expect(list.getTasks().map((t) => t.id).sort()).toEqual(['t-c', 't-s', 't-soap']);

    // Clear only ungrouped completed items
    expect(list.clearCompleted(null)).toBe(1);
    expect(list.getTasks().map((t) => t.id).sort()).toEqual(['t-c', 't-s']);

    // Restore Produce's completed item + comment
    expect(list.restoreDeleted(produceSnap!)).toBe(1);
    expect(list.getCommentsForTask('t-a').map((c) => c.body)).toEqual(['Honeycrisp']);

    // Undefined clears all completed items across sections
    expect(list.clearCompleted()).toBe(2);
    expect(list.getTasks().map((t) => t.id)).toEqual(['t-s']);
  });

  it('restores a deleted comment with its original metadata when its task still exists', () => {
    const list = new ListDoc();
    list.addTask('Coffee beans', 't-coffee');
    const created = list.addComment('t-coffee', 'Whole bean', {
      id: 'c-1',
      author: 'Maya',
      deviceId: 'dev-1',
    })!;

    expect(list.deleteComment(created.id)).toBe(true);
    expect(list.getCommentsForTask('t-coffee')).toEqual([]);

    expect(list.restoreComment(created)).toBe(true);
    expect(list.getCommentsForTask('t-coffee')).toEqual([created]);
    // Duplicate restore is a no-op
    expect(list.restoreComment(created)).toBe(false);

    // Restoring onto a deleted task is safely rejected
    list.deleteTask('t-coffee');
    expect(list.restoreComment({ ...created, id: 'c-2' })).toBe(false);
  });

  it('records task creator metadata, updates live via setAuthorName, and preserves it on restore', () => {
    const list = new ListDoc();
    const task = list.addTask('Sourdough', 't-bread', {
      author: 'calm-cedar',
      deviceId: 'dev-a',
    });
    expect(task.author).toBe('calm-cedar');
    expect(task.deviceId).toBe('dev-a');

    const bulk = list.addTasks(
      [{ title: 'Butter', id: 't-butter' }],
      { author: 'calm-cedar', deviceId: 'dev-a' },
    );
    expect(bulk[0].author).toBe('calm-cedar');
    expect(bulk[0].deviceId).toBe('dev-a');

    // Device participated via tasks alone -> setAuthorName updates creator live
    expect(list.setAuthorName('dev-a', 'Ramon')).toBe(true);
    expect(list.getTasks().find((t) => t.id === 't-bread')?.author).toBe('Ramon');
    expect(list.getTasks().find((t) => t.id === 't-butter')?.author).toBe('Ramon');

    // Delete + restore preserves creator metadata
    const snap = list.deleteTaskWithSnapshot('t-bread')!;
    expect(snap.tasks[0].author).toBe('Ramon');
    expect(snap.tasks[0].deviceId).toBe('dev-a');
    expect(list.restoreDeleted(snap)).toBe(1);
    const restored = list.getTasks().find((t) => t.id === 't-bread')!;
    expect(restored.author).toBe('Ramon');
    expect(restored.deviceId).toBe('dev-a');
  });

  it('supports CRDT-safe undo and redo for task edits, deletes, toggles, moves, and list title with labels', () => {
    const list = new ListDoc();
    expect(list.getHistoryState()).toEqual({
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
    });

    list.addTask('Buy oat milk', 't1');
    expect(list.getHistoryState().undoLabel).toBe('Added "Buy oat milk"');

    list.renameTask('t1', 'asdfgh');
    expect(list.getTasks()[0].title).toBe('asdfgh');
    expect(list.getHistoryState().undoLabel).toBe('Edited "Buy oat milk"');

    // No-op rename does not push onto undo stack
    expect(list.renameTask('t1', 'asdfgh')).toBe(false);
    expect(list.undoManager.undoStack).toHaveLength(2);

    // Undo restores previous task title and moves label to redo stack
    expect(list.undo()).toEqual({ undone: true, label: 'Edited "Buy oat milk"' });
    expect(list.getTasks()[0].title).toBe('Buy oat milk');
    expect(list.getHistoryState()).toEqual({
      canUndo: true,
      canRedo: true,
      undoLabel: 'Added "Buy oat milk"',
      redoLabel: 'Edited "Buy oat milk"',
    });

    // Redo reapplies edit and restores undo label
    expect(list.redo()).toEqual({ redone: true, label: 'Edited "Buy oat milk"' });
    expect(list.getTasks()[0].title).toBe('asdfgh');
    expect(list.getHistoryState().undoLabel).toBe('Edited "Buy oat milk"');

    // Delete with comment, then undo restores both task and comment atomically
    list.addComment('t1', 'Barista edition', { id: 'c1', author: 'Ramon', deviceId: 'dev-1' });
    list.deleteTask('t1');
    expect(list.getTasks()).toHaveLength(0);
    expect(list.getComments()).toHaveLength(0);

    expect(list.undo()).toEqual({ undone: true, label: 'Deleted "asdfgh"' });
    expect(list.getTasks()).toHaveLength(1);
    expect(list.getCommentsForTask('t1').map((c) => c.body)).toEqual(['Barista edition']);

    // Remote edits are not undone and survive local undo
    const peer = new ListDoc();
    Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(list.doc), 'webrtc');
    peer.addTask('Remote item', 't-remote');
    Y.applyUpdate(list.doc, Y.encodeStateAsUpdate(peer.doc), 'webrtc');

    list.toggleTask('t1');
    expect(list.getTasks().find((t) => t.id === 't1')?.completed).toBe(true);
    expect(list.undo()).toEqual({ undone: true, label: 'Completed "asdfgh"' });
    expect(list.getTasks().find((t) => t.id === 't1')?.completed).toBe(false);
    expect(list.getTasks().find((t) => t.id === 't-remote')?.title).toBe('Remote item');
  });
});
