import type { TaskItem } from '../crdt/listDoc';
import { TaskRow } from './TaskRow';

export interface TaskListProps {
  tasks: TaskItem[];
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onClearCompleted: () => void;
}

export function TaskList({
  tasks,
  onToggle,
  onRename,
  onDelete,
  onClearCompleted,
}: TaskListProps) {
  if (tasks.length === 0) {
    return (
      <section className="empty-state" aria-label="Empty list">
        <div className="empty-mark" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
        <h2 className="empty-title">Empty list</h2>
        <p className="empty-copy">
          Add your first item below.
        </p>
      </section>
    );
  }

  const active = tasks.filter((t) => !t.completed);
  const completed = tasks.filter((t) => t.completed);

  return (
    <>
      {active.length > 0 && (
        <section className="task-section" aria-label="Active items">
          <ul className="task-list">
            {active.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onToggle={onToggle}
                onRename={onRename}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </section>
      )}

      {completed.length > 0 && (
        <section className="task-section" aria-label="Completed items">
          <div className="section-header">
            <span className="section-label">Completed ({completed.length})</span>
            <button type="button" className="text-action" onClick={onClearCompleted}>
              Clear completed
            </button>
          </div>
          <ul className="task-list">
            {completed.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onToggle={onToggle}
                onRename={onRename}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
