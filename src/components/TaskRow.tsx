import { useEffect, useRef, useState } from 'react';
import type { TaskItem } from '../crdt/listDoc';

export interface TaskRowProps {
  task: TaskItem;
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}

export function TaskRow({ task, onToggle, onRename, onDelete }: TaskRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(task.title);
    }
  }, [task.title, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed.length > 0 && trimmed !== task.title) {
      onRename(task.id, trimmed);
    } else {
      setDraft(task.title);
    }
  };

  return (
    <li className="task-row">
      <button
        type="button"
        className="task-check-btn"
        onClick={() => onToggle(task.id)}
        aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Complete "${task.title}"`}
        aria-pressed={task.completed}
      >
        <span className={`task-check${task.completed ? ' task-check--done' : ''}`}>
          {task.completed && (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M2.5 6.25 4.85 8.6 9.5 3.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      </button>

      {editing ? (
        <input
          ref={inputRef}
          type="text"
          className="task-edit-input"
          aria-label={`Edit "${task.title}"`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
            } else if (e.key === 'Escape') {
              setDraft(task.title);
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={`task-title-btn${task.completed ? ' task-title-btn--done' : ''}`}
          onClick={() => setEditing(true)}
          title="Tap to rename"
        >
          {task.title}
        </button>
      )}

      <button
        type="button"
        className="task-delete-btn"
        onClick={() => onDelete(task.id)}
        aria-label={`Delete "${task.title}"`}
      >
        ×
      </button>
    </li>
  );
}
