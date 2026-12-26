import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { SectionItem, TaskItem } from '../crdt/listDoc';

export interface TaskRowProps {
  task: TaskItem;
  commentCount: number;
  sections: SectionItem[];
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSetSection: (id: string, sectionId: string | null) => void;
  onDelete: (id: string) => void;
  onOpenComments: (id: string) => void;
}

export function TaskRow({
  task,
  commentCount,
  sections,
  onToggle,
  onRename,
  onSetSection,
  onDelete,
  onOpenComments,
}: TaskRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);
  const rowRef = useRef<HTMLLIElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suppressBlurRef = useRef(false);

  useEffect(() => {
    if (!editing) {
      setDraft(task.title);
    }
  }, [task.title, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
      inputRef.current?.scrollIntoView?.({ block: 'nearest' });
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

  const guardPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    suppressBlurRef.current = true;
  };

  const handleAssignSection = (sectionId: string | null) => {
    suppressBlurRef.current = false;
    const trimmed = draft.trim();
    if (trimmed.length > 0 && trimmed !== task.title) {
      onRename(task.id, trimmed);
    }
    onSetSection(task.id, sectionId);
    setEditing(false);
  };

  return (
    <li className="task-row" ref={rowRef}>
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
        <div className="task-edit-wrap">
          <input
            ref={inputRef}
            type="text"
            className="task-edit-input"
            aria-label={`Edit "${task.title}"`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => {
              if (
                suppressBlurRef.current ||
                rowRef.current?.contains(e.relatedTarget as Node | null)
              ) {
                suppressBlurRef.current = false;
                return;
              }
              commit();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commit();
              } else if (e.key === 'Escape') {
                setDraft(task.title);
                setEditing(false);
              }
            }}
          />
          {sections.length > 0 && (
            <div className="task-section-chips" role="group" aria-label={`Section for "${task.title}"`}>
              <button
                type="button"
                className={`section-pill${task.sectionId === null ? ' section-pill--active' : ''}`}
                aria-pressed={task.sectionId === null}
                onPointerDown={guardPointerDown}
                onClick={() => handleAssignSection(null)}
              >
                None
              </button>
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`section-pill${task.sectionId === section.id ? ' section-pill--active' : ''}`}
                  aria-pressed={task.sectionId === section.id}
                  onPointerDown={guardPointerDown}
                  onClick={() => handleAssignSection(section.id)}
                >
                  {section.title}
                </button>
              ))}
            </div>
          )}
          <div className="task-edit-actions">
            <button
              type="button"
              className="text-action"
              onPointerDown={guardPointerDown}
              onClick={() => {
                suppressBlurRef.current = false;
                commit();
              }}
            >
              Done
            </button>
            <button
              type="button"
              className="text-action text-action--danger"
              aria-label={`Delete "${task.title}"`}
              onPointerDown={guardPointerDown}
              onClick={() => {
                suppressBlurRef.current = false;
                setEditing(false);
                onDelete(task.id);
              }}
            >
              Delete
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={`task-title-btn${task.completed ? ' task-title-btn--done' : ''}`}
          onClick={() => setEditing(true)}
          title="Tap to edit"
        >
          {task.title}
        </button>
      )}

      <button
        type="button"
        className={`task-comment-btn${commentCount > 0 ? ' task-comment-btn--has-comments' : ''}`}
        onClick={() => onOpenComments(task.id)}
        aria-label={
          commentCount > 0
            ? `Comments on "${task.title}" (${commentCount})`
            : `Comment on "${task.title}"`
        }
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 3.75A1.75 1.75 0 0 1 4.75 2h6.5A1.75 1.75 0 0 1 13 3.75v5A1.75 1.75 0 0 1 11.25 10.5H7.2l-2.6 2.25a.4.4 0 0 1-.66-.3V10.5h.06A1.75 1.75 0 0 1 3 8.75v-5Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
        {commentCount > 0 && <span className="task-comment-count">{commentCount}</span>}
      </button>
    </li>
  );
}
