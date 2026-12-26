import * as Y from 'yjs';
import { deriveHandleFromId } from '../storage/handles';
import type { ParsedTaskInput } from './parseTaskList';

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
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

export interface ListSnapshot {
  title: string;
  tasks: TaskItem[];
  comments: CommentItem[];
}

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
  readonly tasks: Y.Map<Y.Map<unknown>>;
  readonly comments: Y.Map<Y.Map<unknown>>;
  readonly authors: Y.Map<unknown>;

  constructor(doc?: Y.Doc) {
    this.doc = doc ?? new Y.Doc();
    this.meta = this.doc.getMap<unknown>('meta');
    this.tasks = this.doc.getMap<Y.Map<unknown>>('tasks');
    this.comments = this.doc.getMap<Y.Map<unknown>>('comments');
    this.authors = this.doc.getMap<unknown>('authors');
  }

  getTitle(): string {
    const raw = this.meta.get('title');
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw;
    }
    return DEFAULT_LIST_TITLE;
  }

  setTitle(title: string): void {
    const now = Date.now();
    this.doc.transact(() => {
      this.meta.set('title', title);
      this.meta.set('updatedAt', now);
    }, null);
  }

  addTask(title: string, id?: string): TaskItem {
    const taskId = id ?? crypto.randomUUID();
    const now = Date.now();
    const task: TaskItem = {
      id: taskId,
      title,
      completed: false,
      createdAt: now,
      updatedAt: now,
    };

    this.doc.transact(() => {
      const taskMap = new Y.Map<unknown>();
      taskMap.set('title', task.title);
      taskMap.set('completed', task.completed);
      taskMap.set('createdAt', task.createdAt);
      taskMap.set('updatedAt', task.updatedAt);
      this.tasks.set(taskId, taskMap);
    }, null);

    return task;
  }

  addTasks(inputs: ReadonlyArray<ParsedTaskInput & { id?: string }>): TaskItem[] {
    const cleaned = inputs
      .map((item) => ({
        id: item.id,
        title: item.title.trim(),
        completed: Boolean(item.completed),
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

    const baseNow = Math.max(Date.now(), maxTimestamp + cleaned.length);
    const created: TaskItem[] = [];

    this.doc.transact(() => {
      cleaned.forEach((item, index) => {
        const taskId = item.id ?? crypto.randomUUID();
        const ts = baseNow - index;
        const task: TaskItem = {
          id: taskId,
          title: item.title,
          completed: item.completed,
          createdAt: ts,
          updatedAt: ts,
        };
        const taskMap = new Y.Map<unknown>();
        taskMap.set('title', task.title);
        taskMap.set('completed', task.completed);
        taskMap.set('createdAt', task.createdAt);
        taskMap.set('updatedAt', task.updatedAt);
        this.tasks.set(taskId, taskMap);
        created.push(task);
      });
    }, null);

    return created;
  }

  renameTask(id: string, title: string): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const now = Date.now();
    this.doc.transact(() => {
      taskMap.set('title', title);
      taskMap.set('updatedAt', now);
    }, null);
    return true;
  }

  toggleTask(id: string): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const next = !readBoolean(taskMap.get('completed'), false);
    const now = Date.now();
    this.doc.transact(() => {
      taskMap.set('completed', next);
      taskMap.set('updatedAt', now);
    }, null);
    return true;
  }

  setTaskCompleted(id: string, completed: boolean): boolean {
    const taskMap = this.tasks.get(id);
    if (!taskMap) return false;
    const now = Date.now();
    this.doc.transact(() => {
      taskMap.set('completed', completed);
      taskMap.set('updatedAt', now);
    }, null);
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

  deleteTask(id: string): boolean {
    if (!this.tasks.has(id)) return false;
    this.doc.transact(() => {
      this.tasks.delete(id);
      this.removeCommentsForTaskIds(new Set([id]));
    }, null);
    return true;
  }

  clearCompleted(): number {
    const toRemove: string[] = [];
    this.tasks.forEach((taskMap, id) => {
      if (readBoolean(taskMap.get('completed'), false)) {
        toRemove.push(id);
      }
    });
    if (toRemove.length === 0) return 0;

    const removedSet = new Set(toRemove);
    this.doc.transact(() => {
      for (const id of toRemove) {
        this.tasks.delete(id);
      }
      this.removeCommentsForTaskIds(removedSet);
    }, null);
    return toRemove.length;
  }

  private hasDeviceParticipated(deviceId: string): boolean {
    if (!deviceId) return false;
    if (this.authors.has(deviceId)) return true;
    let found = false;
    this.comments.forEach((commentMap) => {
      if (!found && readString(commentMap.get('deviceId'), '') === deviceId) {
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

    this.doc.transact(() => {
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
    }, null);

    return comment;
  }

  deleteComment(commentId: string): boolean {
    if (!this.comments.has(commentId)) return false;
    this.doc.transact(() => {
      this.comments.delete(commentId);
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

  getTasks(): TaskItem[] {
    const items: TaskItem[] = [];
    this.tasks.forEach((taskMap, id) => {
      items.push({
        id,
        title: readString(taskMap.get('title'), ''),
        completed: readBoolean(taskMap.get('completed'), false),
        createdAt: readNumber(taskMap.get('createdAt'), 0),
        updatedAt: readNumber(taskMap.get('updatedAt'), 0),
      });
    });

    items.sort((a, b) => {
      if (a.completed !== b.completed) {
        return a.completed ? 1 : -1;
      }
      if (!a.completed) {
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
      tasks: this.getTasks(),
      comments: this.getComments(),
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
    this.doc.destroy();
  }
}
