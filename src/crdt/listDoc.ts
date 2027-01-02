import * as Y from 'yjs';
import { deriveHandleFromId } from '../storage/handles';
import type { ParsedTaskInput } from './parseTaskList';

export interface SectionItem {
  id: string;
  title: string;
  order: number;
  createdAt: number;
}

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  sectionId: string | null;
  order?: number;
  author?: string;
  deviceId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommentItem {
  id: string;
  taskId: string;
  body: string;
  author: string;
  deviceId: string;
  createdAt: number;
}

export interface PhotoItem {
  id: string;
  taskId: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  author: string;
  deviceId: string;
  createdAt: number;
}

export interface ListSnapshot {
  title: string;
  sections: SectionItem[];
  tasks: TaskItem[];
  comments: CommentItem[];
  photos: PhotoItem[];
}

export interface DeletedTasksSnapshot {
  tasks: TaskItem[];
  comments: CommentItem[];
  photos: PhotoItem[];
}

export interface DeletedSectionSnapshot {
  section: SectionItem;
  taskIds: string[];
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

const MAX_UNDO_STACK_SIZE = 100;

export const DEFAULT_LIST_TITLE = 'Untitled list';

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export class ListDoc {
  readonly doc: Y.Doc;
  readonly meta: Y.Map<unknown>;
  readonly sections: Y.Map<Y.Map<unknown>>;
  readonly tasks: Y.Map<Y.Map<unknown>>;
  readonly comments: Y.Map<Y.Map<unknown>>;
  readonly photos: Y.Map<Y.Map<unknown>>;
  readonly authors: Y.Map<unknown>;
  readonly undoManager: Y.UndoManager;

  private pendingUndoLabel: string | null = null;
  private pendingRedoLabel: string | null = null;
  private readonly historyListeners = new Set<(state: HistoryState) => void>();

  constructor(doc?: Y.Doc) {
    this.doc = doc ?? new Y.Doc();
    this.meta = this.doc.getMap<unknown>('meta');
    this.sections = this.doc.getMap<Y.Map<unknown>>('sections');
    this.tasks = this.doc.getMap<Y.Map<unknown>>('tasks');
    this.comments = this.doc.getMap<Y.Map<unknown>>('comments');
    this.photos = this.doc.getMap<Y.Map<unknown>>('photos');
    this.authors = this.doc.getMap<unknown>('authors');
    this.undoManager = new Y.UndoManager(
      [this.meta, this.sections, this.tasks, this.comments, this.photos],
      {
        captureTimeout: 0,
        trackedOrigins: new Set([null]),
      },
    );

    this.undoManager.on(
      'stack-item-added',
      (event: { stackItem: { meta: Map<unknown, unknown> }; type: 'undo' | 'redo' }) => {
        if (event.type === 'undo' && this.pendingUndoLabel) {
          event.stackItem.meta.set('label', this.pendingUndoLabel);
        } else if (event.type === 'redo' && this.pendingRedoLabel) {
          event.stackItem.meta.set('label', this.pendingRedoLabel);
        }
        if (this.undoManager.undoStack.length > MAX_UNDO_STACK_SIZE) {
          this.undoManager.undoStack.shift();
        }
        this.emitHistoryChange();
      },
    );
    this.undoManager.on('stack-item-popped', () => {
      this.emitHistoryChange();
    });
    this.undoManager.on('stack-cleared', () => {
      this.emitHistoryChange();
    });
  }

  private transactWithLabel(label: string, fn: () => void): void {
    this.pendingUndoLabel = label;
    try {
      this.doc.transact(fn, null);
    } finally {
      this.pendingUndoLabel = null;
    }
  }

  private emitHistoryChange(): void {
    if (this.historyListeners.size === 0) return;
    const state = this.getHistoryState();
    for (const listener of this.historyListeners) {
      listener(state);
    }
  }

  getHistoryState(): HistoryState {
    const topUndo =
      this.undoManager.undoStack[this.undoManager.undoStack.length - 1];
    const topRedo =
      this.undoManager.redoStack[this.undoManager.redoStack.length - 1];
    const undoLabel =
      topUndo && typeof topUndo.meta.get('label') === 'string'
        ? (topUndo.meta.get('label') as string)
        : null;
    const redoLabel =
      topRedo && typeof topRedo.meta.get('label') === 'string'
        ? (topRedo.meta.get('label') as string)
        : null;
    return {
      canUndo: this.undoManager.undoStack.length > 0,
      canRedo: this.undoManager.redoStack.length > 0,
      undoLabel,
      redoLabel,
    };
  }

  onHistoryChange(listener: (state: HistoryState) => void): () => void {
    this.historyListeners.add(listener);
    return () => {
      this.historyListeners.delete(listener);
    };
  }

  undo(): { undone: boolean; label: string | null } {
    const top =
      this.undoManager.undoStack[this.undoManager.undoStack.length - 1];
    if (!top) return { undone: false, label: null };
    const label =
      typeof top.meta.get('label') === 'string'
        ? (top.meta.get('label') as string)
        : null;
    this.pendingRedoLabel = label;
    try {
      const result = this.undoManager.undo();
      return { undone: result !== null, label: result !== null ? label : null };
    } finally {
      this.pendingRedoLabel = null;
    }
  }

  redo(): { redone: boolean; label: string | null } {
    const top =
      this.undoManager.redoStack[this.undoManager.redoStack.length - 1];
    if (!top) return { redone: false, label: null };
    const label =
      typeof top.meta.get('label') === 'string'
        ? (top.meta.get('label') as string)
        : null;
    this.pendingUndoLabel = label;
    try {
      const result = this.undoManager.redo();
      return { redone: result !== null, label: result !== null ? label : null };
    } finally {
      this.pendingUndoLabel = null;
    }
  }

  clearHistory(): void {
    this.undoManager.clear();
  }

  getTitle(): string {
    const raw = this.meta.get('title');
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw;
    }
    return DEFAULT_LIST_TITLE;
  }

  setTitle(title: string): void {
    if (this.meta.get('title') === title) return;
    const now = Date.now();
    this.transactWithLabel('Renamed list', () => {
      this.meta.set('title', title);
      this.meta.set('updatedAt', now);
    });
  }

  getSections(): SectionItem[] {
    const items: SectionItem[] = [];
    this.sections.forEach((sectionMap, id) => {
      const title = readString(sectionMap.get('title'), '').trim();
      if (!title) return;
      items.push({
        id,
        title,
        order: readNumber(sectionMap.get('order'), 0),
        createdAt: readNumber(sectionMap.get('createdAt'), 0),
      });
    });

    items.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });

    return items;
  }

  findSectionByTitle(title: string): SectionItem | undefined {
    const needle = title.trim().toLowerCase();
    if (!needle) return undefined;
    return this.getSections().find((s) => s.title.toLowerCase() === needle);
  }

  addSection(title: string, id?: string): SectionItem | null {
    const trimmed = title.trim();
    if (!trimmed) return null;

    let maxOrder = 0;
    this.sections.forEach((sectionMap) => {
      const order = readNumber(sectionMap.get('order'), 0);
      if (order > maxOrder) maxOrder = order;
    });

    const sectionId = id ?? crypto.randomUUID();
    const section: SectionItem = {
      id: sectionId,
      title: trimmed,
      order: maxOrder + 1000,
      createdAt: Date.now(),
    };

    this.transactWithLabel(`Added section "${section.title}"`, () => {
      const sectionMap = new Y.Map<unknown>();
      sectionMap.set('title', section.title);
      sectionMap.set('order', section.order);
      sectionMap.set('createdAt', section.createdAt);
      this.sections.set(sectionId, sectionMap);
    });

    return section;
  }

  renameSection(id: string, title: string): boolean {
    const trimmed = title.trim();
    const sectionMap = this.sections.get(id);
    if (!sectionMap || !trimmed) return false;
    const prevTitle = readString(sectionMap.get('title'), '').trim();
    if (prevTitle === trimmed) return false;
    this.transactWithLabel(
      prevTitle ? `Renamed section "${prevTitle}"` : `Renamed section "${trimmed}"`,
      () => {
        sectionMap.set('title', trimmed);
      },
    );
    return true;
  }

  moveSection(id: string, direction: 'up' | 'down'): boolean {
    const ordered = this.getSections();
    const index = ordered.findIndex((s) => s.id === id);
    if (index === -1) return false;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    return this.moveSectionToIndex(id, targetIndex);
  }

  moveSectionToIndex(id: string, targetIndex: number): boolean {
    const ordered = this.getSections();
    const index = ordered.findIndex((s) => s.id === id);
    if (index === -1) return false;
    if (targetIndex < 0 || targetIndex >= ordered.length || targetIndex === index) {
      return false;
    }

    const moving = ordered[index];
    const withoutMoving = ordered.filter((s) => s.id !== id);
    withoutMoving.splice(targetIndex, 0, moving);

    const prev = withoutMoving[targetIndex - 1];
    const next = withoutMoving[targetIndex + 1];

    this.transactWithLabel(`Moved section "${moving.title}"`, () => {
      if (!prev && next) {
        this.sections.get(id)?.set('order', next.order - 1000);
      } else if (prev && !next) {
        this.sections.get(id)?.set('order', prev.order + 1000);
      } else if (prev && next) {
        if (next.order - prev.order > 0.001) {
          this.sections.get(id)?.set('order', (prev.order + next.order) / 2);
        } else {
          withoutMoving.forEach((s, i) => {
            this.sections.get(s.id)?.set('order', (i + 1) * 1000);
          });
        }
      }
    });

    return true;
  }

  deleteSection(id: string): boolean {
    const sectionMap = this.sections.get(id);
    if (!sectionMap) return false;
    const sectionTitle = readString(sectionMap.get('title'), '').trim();
    this.transactWithLabel(
      sectionTitle ? `Deleted section "${sectionTitle}"` : 'Deleted section',
      () => {
        this.sections.delete(id);
        this.tasks.forEach((taskMap) => {
          if (taskMap.get('sectionId') === id) {
            taskMap.set('sectionId', null);
          }
        });
      },
    );
    return true;
  }

  deleteSectionWithSnapshot(id: string): DeletedSectionSnapshot | null {
    if (!this.sections.has(id)) return null;
    const section = this.getSections().find((s) => s.id === id);
    if (!section) {
      this.deleteSection(id);
      return null;
    }
    const taskIds: string[] = [];
    this.tasks.forEach((taskMap, taskId) => {
      if (taskMap.get('sectionId') === id) {
        taskIds.push(taskId);
      }
    });
    this.deleteSection(id);
    return { section, taskIds };
  }

  restoreDeletedSection(snapshot: DeletedSectionSnapshot): boolean {
    const { section, taskIds } = snapshot;
    this.doc.transact(() => {
      if (!this.sections.has(section.id)) {
        const sectionMap = new Y.Map<unknown>();
        sectionMap.set('title', section.title);
        sectionMap.set('order', section.order);
        sectionMap.set('createdAt', section.createdAt);
        this.sections.set(section.id, sectionMap);
      }
      for (const taskId of taskIds) {
        const taskMap = this.tasks.get(taskId);
        if (!taskMap) continue;
        const currentSectionId = taskMap.get('sectionId');
        if (currentSectionId === null || currentSectionId === undefined) {
          taskMap.set('sectionId', section.id);
        }
      }
    }, null);
    return true;
  }

  private getMinTaskOrder(): number {
    let min = Infinity;
    this.tasks.forEach((taskMap) => {
      const raw = taskMap.get('order');
      if (typeof raw === 'number' && Number.isFinite(raw) && raw < min) {
        min = raw;
      }
    });
    return min;
  }

  addTask(
    title: string,
    id?: string,
    options?: {
      sectionId?: string | null;
      completed?: boolean;
      author?: string;
      deviceId?: string;
    },
  ): TaskItem {
    const taskId = id ?? crypto.randomUUID();
    const now = Date.now();
    const minOrder = this.getMinTaskOrder();
    const order = Number.isFinite(minOrder) ? minOrder - 1000 : 1000;
    const sectionId =
      options?.sectionId && this.sections.has(options.sectionId)
        ? options.sectionId
        : null;
    const deviceId = options?.deviceId ?? '';
    const author =
      (options?.author ?? '').trim() ||
      (deviceId ? deriveHandleFromId(deviceId) : '');
    const task: TaskItem = {
      id: taskId,
      title,
      completed: Boolean(options?.completed),
      sectionId,
      order,
      ...(author ? { author } : {}),
      ...(deviceId ? { deviceId } : {}),
      createdAt: now,
      updatedAt: now,
    };

    this.transactWithLabel(`Added "${task.title}"`, () => {
      const taskMap = new Y.Map<unknown>();
      taskMap.set('title', task.title);
      taskMap.set('completed', task.completed);
      taskMap.set('sectionId', task.sectionId);
      taskMap.set('order', task.order);
      if (author) {
        taskMap.set('author', author);
      }
      if (deviceId) {
        taskMap.set('deviceId', deviceId);
      }
      taskMap.set('createdAt', task.createdAt);
      taskMap.set('updatedAt', task.updatedAt);
      this.tasks.set(taskId, taskMap);
      if (deviceId && author) {
        this.authors.set(deviceId, author);
      }
    });

    return task;
  }

  addTasks(
    inputs: ReadonlyArray<ParsedTaskInput & { id?: string }>,
    options?: {
      defaultSectionId?: string | null;
      author?: string;
      deviceId?: string;
    },
  ): TaskItem[] {
    const cleaned = inputs
      .map((item) => ({
        id: item.id,
        title: item.title.trim(),
        completed: Boolean(item.completed),
        sectionId: item.sectionId ?? null,
        sectionTitle: item.sectionTitle?.trim() || '',
      }))
      .filter((item) => item.title.length > 0);

    if (cleaned.length === 0) return [];

    let maxTimestamp = 0;
    this.tasks.forEach((taskMap) => {
      const created = readNumber(taskMap.get('createdAt'), 0);
      const updated = readNumber(taskMap.get('updatedAt'), 0);
      if (created > maxTimestamp) maxTimestamp = created;
      if (updated > maxTimestamp) maxTimestamp = updated;
    });

    const sectionTitleToId = new Map<string, string>();
    let maxSectionOrder = 0;
    this.sections.forEach((sectionMap, id) => {
      const title = readString(sectionMap.get('title'), '').trim();
      if (title) {
        sectionTitleToId.set(title.toLowerCase(), id);
      }
      const order = readNumber(sectionMap.get('order'), 0);
      if (order > maxSectionOrder) maxSectionOrder = order;
    });

    let nextSectionOrder = maxSectionOrder + 1000;
    const minOrder = this.getMinTaskOrder();
    const startOrder = Number.isFinite(minOrder)
      ? minOrder - cleaned.length * 1000
      : 1000;
    const baseNow = Math.max(Date.now(), maxTimestamp + cleaned.length);
    const deviceId = options?.deviceId ?? '';
    const author =
      (options?.author ?? '').trim() ||
      (deviceId ? deriveHandleFromId(deviceId) : '');
    const created: TaskItem[] = [];

    const addTasksLabel =
      cleaned.length === 1
        ? `Added "${cleaned[0].title}"`
        : `Added ${cleaned.length} items`;

    this.transactWithLabel(addTasksLabel, () => {
      cleaned.forEach((item, index) => {
        let resolvedSectionId: string | null = null;
        if (item.sectionTitle) {
          const key = item.sectionTitle.toLowerCase();
          const existingId = sectionTitleToId.get(key);
          if (existingId) {
            resolvedSectionId = existingId;
          } else {
            const newSectionId = crypto.randomUUID();
            const sectionMap = new Y.Map<unknown>();
            sectionMap.set('title', item.sectionTitle);
            sectionMap.set('order', nextSectionOrder);
            sectionMap.set('createdAt', baseNow);
            this.sections.set(newSectionId, sectionMap);
            sectionTitleToId.set(key, newSectionId);
            nextSectionOrder += 1000;
            resolvedSectionId = newSectionId;
          }
        } else if (item.sectionId && this.sections.has(item.sectionId)) {
          resolvedSectionId = item.sectionId;
        } else if (
          options?.defaultSectionId &&
          this.sections.has(options.defaultSectionId)
        ) {
          resolvedSectionId = options.defaultSectionId;
        }

        const taskId = item.id ?? crypto.randomUUID();
        const ts = baseNow - index;
        const task: TaskItem = {
          id: taskId,
          title: item.title,
          completed: item.completed,
          sectionId: resolvedSectionId,
          order: startOrder + index * 1000,
          ...(author ? { author } : {}),
          ...(deviceId ? { deviceId } : {}),
          createdAt: ts,
          updatedAt: ts,
        };
        const taskMap = new Y.Map<unknown>();
        taskMap.set('title', task.title);
        taskMap.set('completed', task.completed);
        taskMap.set('sectionId', task.sectionId);
        taskMap.set('order', task.order);
        if (author) {
          taskMap.set('author', author);
        }
        if (deviceId) {
          taskMap.set('deviceId', deviceId);
        }
        taskMap.set('createdAt', task.createdAt);
        taskMap.set('updatedAt', task.updatedAt);
        this.tasks.set(taskId, taskMap);
        created.push(task);
      });
      if (deviceId && author) {
        this.authors.set(deviceId, author);
      }
    });

    return created;
  }

  setTaskSection(id: string, sectionId: string | null): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    if (sectionId !== null && !this.sections.has(sectionId)) return false;
    const rawCurrent = taskMap.get('sectionId');
    const currentSectionId =
      typeof rawCurrent === 'string' && this.sections.has(rawCurrent)
        ? rawCurrent
        : null;
    if (currentSectionId === sectionId) return false;
    const taskTitle = readString(taskMap.get('title'), '');
    this.transactWithLabel(
      taskTitle ? `Moved "${taskTitle}"` : 'Moved item',
      () => {
        taskMap.set('sectionId', sectionId);
        taskMap.set('updatedAt', Date.now());
      },
    );
    return true;
  }

  moveTask(
    id: string,
    targetSectionId: string | null,
    targetIndex?: number,
  ): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    if (targetSectionId !== null && !this.sections.has(targetSectionId)) {
      return false;
    }

    const activeTasks = this.getTasks().filter((t) => !t.completed);
    const moving = activeTasks.find((t) => t.id === id);
    if (!moving) return false;

    const currentSectionTasks = activeTasks.filter(
      (t) => t.sectionId === moving.sectionId,
    );
    const currentIndex = currentSectionTasks.findIndex((t) => t.id === id);

    const siblings = activeTasks.filter(
      (t) => t.sectionId === targetSectionId && t.id !== id,
    );
    const clampedIndex =
      targetIndex === undefined
        ? siblings.length
        : Math.max(0, Math.min(targetIndex, siblings.length));

    if (moving.sectionId === targetSectionId && currentIndex === clampedIndex) {
      return false;
    }

    const prev = siblings[clampedIndex - 1];
    const next = siblings[clampedIndex];
    const needsRebalance =
      siblings.some((s) => s.order === undefined) ||
      (prev !== undefined &&
        next !== undefined &&
        next.order! - prev.order! <= 0.001);

    const now = Date.now();
    this.transactWithLabel(
      moving.title ? `Moved "${moving.title}"` : 'Moved item',
      () => {
        if (moving.sectionId !== targetSectionId) {
          taskMap.set('sectionId', targetSectionId);
        }
        if (needsRebalance) {
          const reordered = [...siblings];
          reordered.splice(clampedIndex, 0, moving);
          reordered.forEach((item, i) => {
            this.tasks.get(item.id)?.set('order', (i + 1) * 1000);
          });
        } else if (!prev && !next) {
          taskMap.set('order', 1000);
        } else if (!prev && next) {
          taskMap.set('order', next.order! - 1000);
        } else if (prev && !next) {
          taskMap.set('order', prev.order! + 1000);
        } else if (prev && next) {
          taskMap.set('order', (prev.order! + next.order!) / 2);
        }
        taskMap.set('updatedAt', now);
      },
    );

    return true;
  }

  renameTask(id: string, title: string): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const prevTitle = readString(taskMap.get('title'), '');
    if (prevTitle === title) return false;
    const now = Date.now();
    this.transactWithLabel(
      prevTitle ? `Edited "${prevTitle}"` : `Edited "${title}"`,
      () => {
        taskMap.set('title', title);
        taskMap.set('updatedAt', now);
      },
    );
    return true;
  }

  toggleTask(id: string): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const next = !readBoolean(taskMap.get('completed'), false);
    const title = readString(taskMap.get('title'), '');
    const now = Date.now();
    this.transactWithLabel(
      title
        ? next
          ? `Completed "${title}"`
          : `Reopened "${title}"`
        : next
          ? 'Completed item'
          : 'Reopened item',
      () => {
        taskMap.set('completed', next);
        taskMap.set('updatedAt', now);
      },
    );
    return true;
  }

  setTaskCompleted(id: string, completed: boolean): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    if (readBoolean(taskMap.get('completed'), false) === completed) return false;
    const title = readString(taskMap.get('title'), '');
    const now = Date.now();
    this.transactWithLabel(
      title
        ? completed
          ? `Completed "${title}"`
          : `Reopened "${title}"`
        : completed
          ? 'Completed item'
          : 'Reopened item',
      () => {
        taskMap.set('completed', completed);
        taskMap.set('updatedAt', now);
      },
    );
    return true;
  }

  private removeCommentsForTaskIds(taskIds: Set<string>): void {
    if (taskIds.size === 0) return;
    const commentIdsToDelete: string[] = [];
    this.comments.forEach((commentMap, commentId) => {
      const taskId = readString(commentMap.get('taskId'), '');
      if (taskIds.has(taskId)) {
        commentIdsToDelete.push(commentId);
      }
    });
    for (const commentId of commentIdsToDelete) {
      this.comments.delete(commentId);
    }
  }

  private removePhotosForTaskIds(taskIds: Set<string>): void {
    if (taskIds.size === 0) return;
    const photoIdsToDelete: string[] = [];
    this.photos.forEach((photoMap, photoId) => {
      const taskId = readString(photoMap.get('taskId'), '');
      if (taskIds.has(taskId)) {
        photoIdsToDelete.push(photoId);
      }
    });
    for (const photoId of photoIdsToDelete) {
      this.photos.delete(photoId);
    }
  }

  deleteTask(id: string): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const title = readString(taskMap.get('title'), '');
    const taskIds = new Set([id]);
    this.transactWithLabel(title ? `Deleted "${title}"` : 'Deleted item', () => {
      this.tasks.delete(id);
      this.removeCommentsForTaskIds(taskIds);
      this.removePhotosForTaskIds(taskIds);
    });
    return true;
  }

  deleteTaskWithSnapshot(id: string): DeletedTasksSnapshot | null {
    if (!this.tasks.has(id)) return null;
    const task = this.getTasks().find((t) => t.id === id);
    if (!task) return null;
    const comments = this.getCommentsForTask(id);
    const photos = this.getPhotosForTask(id);
    this.deleteTask(id);
    return { tasks: [task], comments, photos };
  }

  clearCompleted(sectionId?: string | null): number {
    const toRemove: string[] = [];
    this.tasks.forEach((taskMap, id) => {
      if (!readBoolean(taskMap.get('completed'), false)) return;
      if (sectionId !== undefined) {
        const rawSectionId = taskMap.get('sectionId');
        const resolvedSectionId =
          typeof rawSectionId === 'string' && this.sections.has(rawSectionId)
            ? rawSectionId
            : null;
        if (resolvedSectionId !== sectionId) return;
      }
      toRemove.push(id);
    });
    if (toRemove.length === 0) return 0;

    const removedSet = new Set(toRemove);
    const clearLabel =
      toRemove.length === 1
        ? 'Cleared 1 completed item'
        : `Cleared ${toRemove.length} completed items`;
    this.transactWithLabel(clearLabel, () => {
      for (const id of toRemove) {
        this.tasks.delete(id);
      }
      this.removeCommentsForTaskIds(removedSet);
      this.removePhotosForTaskIds(removedSet);
    });
    return toRemove.length;
  }

  clearCompletedWithSnapshot(sectionId?: string | null): DeletedTasksSnapshot | null {
    const completedTasks = this.getTasks().filter((t) => {
      if (!t.completed) return false;
      return sectionId === undefined ? true : t.sectionId === sectionId;
    });
    if (completedTasks.length === 0) return null;
    const removedIds = new Set(completedTasks.map((t) => t.id));
    const removedComments = this.getComments().filter((c) => removedIds.has(c.taskId));
    const removedPhotos = this.getPhotos().filter((p) => removedIds.has(p.taskId));
    this.clearCompleted(sectionId);
    return { tasks: completedTasks, comments: removedComments, photos: removedPhotos };
  }

  restoreDeleted(snapshot: DeletedTasksSnapshot): number {
    if (snapshot.tasks.length === 0) return 0;

    this.doc.transact(() => {
      for (const task of snapshot.tasks) {
        const sectionId =
          task.sectionId && this.sections.has(task.sectionId) ? task.sectionId : null;
        const taskMap = new Y.Map<unknown>();
        taskMap.set('title', task.title);
        taskMap.set('completed', task.completed);
        taskMap.set('sectionId', sectionId);
        if (typeof task.order === 'number' && Number.isFinite(task.order)) {
          taskMap.set('order', task.order);
        }
        if (task.author) {
          taskMap.set('author', task.author);
        }
        if (task.deviceId) {
          taskMap.set('deviceId', task.deviceId);
        }
        taskMap.set('createdAt', task.createdAt);
        taskMap.set('updatedAt', task.updatedAt);
        this.tasks.set(task.id, taskMap);
      }

      for (const comment of snapshot.comments) {
        if (!this.tasks.has(comment.taskId)) continue;
        const commentMap = new Y.Map<unknown>();
        commentMap.set('taskId', comment.taskId);
        commentMap.set('body', comment.body);
        commentMap.set('author', comment.author);
        commentMap.set('deviceId', comment.deviceId);
        commentMap.set('createdAt', comment.createdAt);
        this.comments.set(comment.id, commentMap);
      }

      for (const photo of snapshot.photos ?? []) {
        if (!this.tasks.has(photo.taskId)) continue;
        const photoMap = new Y.Map<unknown>();
        photoMap.set('taskId', photo.taskId);
        photoMap.set('mimeType', photo.mimeType);
        photoMap.set('width', photo.width);
        photoMap.set('height', photo.height);
        photoMap.set('size', photo.size);
        photoMap.set('author', photo.author);
        photoMap.set('deviceId', photo.deviceId);
        photoMap.set('createdAt', photo.createdAt);
        this.photos.set(photo.id, photoMap);
      }
    }, null);

    return snapshot.tasks.length;
  }

  private hasDeviceParticipated(deviceId: string): boolean {
    if (!deviceId) return false;
    if (this.authors.has(deviceId)) return true;
    let found = false;
    this.tasks.forEach((taskMap) => {
      if (!found && readString(taskMap.get('deviceId'), '') === deviceId) {
        found = true;
      }
    });
    if (found) return true;
    this.comments.forEach((commentMap) => {
      if (!found && readString(commentMap.get('deviceId'), '') === deviceId) {
        found = true;
      }
    });
    if (found) return true;
    this.photos.forEach((photoMap) => {
      if (!found && readString(photoMap.get('deviceId'), '') === deviceId) {
        found = true;
      }
    });
    return found;
  }

  setAuthorName(deviceId: string, name: string): boolean {
    const trimmed = name.trim();
    if (!deviceId || !trimmed) return false;
    if (!this.hasDeviceParticipated(deviceId)) return false;
    if (readString(this.authors.get(deviceId), '') === trimmed) return false;
    this.doc.transact(() => {
      this.authors.set(deviceId, trimmed);
    }, null);
    return true;
  }

  addComment(
    taskId: string,
    body: string,
    options?: { author?: string; deviceId?: string; id?: string },
  ): CommentItem | null {
    const trimmed = body.trim();
    if (!trimmed || !this.tasks.has(taskId)) return null;

    const deviceId = options?.deviceId ?? '';
    const author =
      (options?.author ?? '').trim() || (deviceId ? deriveHandleFromId(deviceId) : '');
    const commentId = options?.id ?? crypto.randomUUID();
    const comment: CommentItem = {
      id: commentId,
      taskId,
      body: trimmed,
      author,
      deviceId,
      createdAt: Date.now(),
    };

    this.transactWithLabel('Added comment', () => {
      const commentMap = new Y.Map<unknown>();
      commentMap.set('taskId', comment.taskId);
      commentMap.set('body', comment.body);
      commentMap.set('author', comment.author);
      commentMap.set('deviceId', comment.deviceId);
      commentMap.set('createdAt', comment.createdAt);
      this.comments.set(commentId, commentMap);
      if (deviceId && author) {
        this.authors.set(deviceId, author);
      }
    });

    return comment;
  }

  deleteComment(commentId: string): boolean {
    if (!this.comments.has(commentId)) return false;
    this.transactWithLabel('Deleted comment', () => {
      this.comments.delete(commentId);
    });
    return true;
  }

  restoreComment(comment: CommentItem): boolean {
    if (!this.tasks.has(comment.taskId) || this.comments.has(comment.id)) {
      return false;
    }
    this.doc.transact(() => {
      const commentMap = new Y.Map<unknown>();
      commentMap.set('taskId', comment.taskId);
      commentMap.set('body', comment.body);
      commentMap.set('author', comment.author);
      commentMap.set('deviceId', comment.deviceId);
      commentMap.set('createdAt', comment.createdAt);
      this.comments.set(comment.id, commentMap);
    }, null);
    return true;
  }

  getComments(): CommentItem[] {
    const items: CommentItem[] = [];
    this.comments.forEach((commentMap, id) => {
      const taskId = readString(commentMap.get('taskId'), '');
      if (!taskId || !this.tasks.has(taskId)) return;
      const deviceId = readString(commentMap.get('deviceId'), '');
      const liveAuthor = deviceId ? readString(this.authors.get(deviceId), '').trim() : '';
      const storedAuthor = readString(commentMap.get('author'), '').trim();
      const author = liveAuthor || storedAuthor || (deviceId ? deriveHandleFromId(deviceId) : '');
      items.push({
        id,
        taskId,
        body: readString(commentMap.get('body'), ''),
        author,
        deviceId,
        createdAt: readNumber(commentMap.get('createdAt'), 0),
      });
    });

    items.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });

    return items;
  }

  getCommentsForTask(taskId: string): CommentItem[] {
    return this.getComments().filter((c) => c.taskId === taskId);
  }

  addPhoto(
    taskId: string,
    meta: {
      id?: string;
      mimeType: string;
      width: number;
      height: number;
      size: number;
      author?: string;
      deviceId?: string;
    },
  ): PhotoItem | null {
    if (!this.tasks.has(taskId)) return null;
    const mimeType = meta.mimeType.trim();
    if (!mimeType) return null;

    const deviceId = meta.deviceId ?? '';
    const author =
      (meta.author ?? '').trim() || (deviceId ? deriveHandleFromId(deviceId) : '');
    const photoId = meta.id ?? crypto.randomUUID();
    const photo: PhotoItem = {
      id: photoId,
      taskId,
      mimeType,
      width: Math.max(0, Math.round(meta.width)),
      height: Math.max(0, Math.round(meta.height)),
      size: Math.max(0, Math.round(meta.size)),
      author,
      deviceId,
      createdAt: Date.now(),
    };

    this.transactWithLabel('Added photo', () => {
      const photoMap = new Y.Map<unknown>();
      photoMap.set('taskId', photo.taskId);
      photoMap.set('mimeType', photo.mimeType);
      photoMap.set('width', photo.width);
      photoMap.set('height', photo.height);
      photoMap.set('size', photo.size);
      photoMap.set('author', photo.author);
      photoMap.set('deviceId', photo.deviceId);
      photoMap.set('createdAt', photo.createdAt);
      this.photos.set(photoId, photoMap);
      if (deviceId && author) {
        this.authors.set(deviceId, author);
      }
    });

    return photo;
  }

  deletePhoto(photoId: string): boolean {
    if (!this.photos.has(photoId)) return false;
    this.transactWithLabel('Deleted photo', () => {
      this.photos.delete(photoId);
    });
    return true;
  }

  restorePhoto(photo: PhotoItem): boolean {
    if (!this.tasks.has(photo.taskId) || this.photos.has(photo.id)) {
      return false;
    }
    this.doc.transact(() => {
      const photoMap = new Y.Map<unknown>();
      photoMap.set('taskId', photo.taskId);
      photoMap.set('mimeType', photo.mimeType);
      photoMap.set('width', photo.width);
      photoMap.set('height', photo.height);
      photoMap.set('size', photo.size);
      photoMap.set('author', photo.author);
      photoMap.set('deviceId', photo.deviceId);
      photoMap.set('createdAt', photo.createdAt);
      this.photos.set(photo.id, photoMap);
    }, null);
    return true;
  }

  getPhotos(): PhotoItem[] {
    const items: PhotoItem[] = [];
    this.photos.forEach((photoMap, id) => {
      const taskId = readString(photoMap.get('taskId'), '');
      if (!taskId || !this.tasks.has(taskId)) return;
      const mimeType = readString(photoMap.get('mimeType'), '');
      if (!mimeType) return;
      const deviceId = readString(photoMap.get('deviceId'), '');
      const liveAuthor = deviceId ? readString(this.authors.get(deviceId), '').trim() : '';
      const storedAuthor = readString(photoMap.get('author'), '').trim();
      const author = liveAuthor || storedAuthor || (deviceId ? deriveHandleFromId(deviceId) : '');
      items.push({
        id,
        taskId,
        mimeType,
        width: readNumber(photoMap.get('width'), 0),
        height: readNumber(photoMap.get('height'), 0),
        size: readNumber(photoMap.get('size'), 0),
        author,
        deviceId,
        createdAt: readNumber(photoMap.get('createdAt'), 0),
      });
    });

    items.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });

    return items;
  }

  getPhotosForTask(taskId: string): PhotoItem[] {
    return this.getPhotos().filter((p) => p.taskId === taskId);
  }

  getTasks(): TaskItem[] {
    const items: TaskItem[] = [];
    this.tasks.forEach((taskMap, id) => {
      const rawSectionId = taskMap.get('sectionId');
      const sectionId =
        typeof rawSectionId === 'string' && this.sections.has(rawSectionId)
          ? rawSectionId
          : null;
      const rawOrder = taskMap.get('order');
      const order =
        typeof rawOrder === 'number' && Number.isFinite(rawOrder)
          ? rawOrder
          : undefined;
      const deviceId = readString(taskMap.get('deviceId'), '');
      const liveAuthor = deviceId
        ? readString(this.authors.get(deviceId), '').trim()
        : '';
      const storedAuthor = readString(taskMap.get('author'), '').trim();
      const author =
        liveAuthor || storedAuthor || (deviceId ? deriveHandleFromId(deviceId) : '');
      items.push({
        id,
        title: readString(taskMap.get('title'), ''),
        completed: readBoolean(taskMap.get('completed'), false),
        sectionId,
        ...(order !== undefined ? { order } : {}),
        ...(author ? { author } : {}),
        ...(deviceId ? { deviceId } : {}),
        createdAt: readNumber(taskMap.get('createdAt'), 0),
        updatedAt: readNumber(taskMap.get('updatedAt'), 0),
      });
    });

    items.sort((a, b) => {
      if (a.completed !== b.completed) {
        return a.completed ? 1 : -1;
      }
      if (!a.completed) {
        const aHasOrder = a.order !== undefined;
        const bHasOrder = b.order !== undefined;
        if (aHasOrder !== bHasOrder) {
          return aHasOrder ? -1 : 1;
        }
        if (aHasOrder && bHasOrder && a.order !== b.order) {
          return a.order! - b.order!;
        }
        if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
        return a.id.localeCompare(b.id);
      }
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return a.id.localeCompare(b.id);
    });

    return items;
  }

  getSnapshot(): ListSnapshot {
    return {
      title: this.getTitle(),
      sections: this.getSections(),
      tasks: this.getTasks(),
      comments: this.getComments(),
      photos: this.getPhotos(),
    };
  }

  subscribe(listener: () => void): () => void {
    const handler = () => listener();
    this.doc.on('update', handler);
    return () => {
      this.doc.off('update', handler);
    };
  }

  destroy(): void {
    this.historyListeners.clear();
    this.undoManager.destroy();
    this.doc.destroy();
  }
}
