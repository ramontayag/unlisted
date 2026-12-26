import type { CommentItem, TaskItem } from '../crdt/listDoc';
import { TaskRow } from './TaskRow';

export interface TaskListProps {
  tasks: TaskItem[];
  comments: CommentItem[];
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onOpenComments: (id: string) => void;
  onClearCompleted: () => void;
}

export function TaskList({
  tasks,
  comments,
  onToggle,
  onRename,
  onDelete,
  onOpenComments,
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
  const commentCounts = new Map<string, number>();
  for (const comment of comments) {
    commentCounts.set(comment.taskId, (commentCounts.get(comment.taskId) ?? 0) + 1);
  }

  return (
    <>
      {active.length > 0 && (
        <section className="task-section" aria-label="Active items">
          <ul className="task-list">
            {active.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                commentCount={commentCounts.get(task.id) ?? 0}
                onToggle={onToggle}
                onRename={onRename}
                onDelete={onDelete}
                onOpenComments={onOpenComments}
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
                commentCount={commentCounts.get(task.id) ?? 0}
                onToggle={onToggle}
                onRename={onRename}
                onDelete={onDelete}
                onOpenComments={onOpenComments}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
