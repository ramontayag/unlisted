import * as Y from 'yjs';

export interface TaskItem {
  id: string;
  title: string;
  completed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface ListSnapshot {
  title: string;
  tasks: TaskItem[];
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

  constructor(doc?: Y.Doc) {
    this.doc = doc ?? new Y.Doc();
    this.meta = this.doc.getMap<unknown>('meta');
    this.tasks = this.doc.getMap<Y.Map<unknown>>('tasks');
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

  deleteTask(id: string): boolean {
    if (!this.tasks.has(id)) return false;
    this.doc.transact(() => {
      this.tasks.delete(id);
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

    this.doc.transact(() => {
      for (const id of toRemove) {
        this.tasks.delete(id);
      }
    }, null);
    return toRemove.length;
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
