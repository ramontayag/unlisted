import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from 'react';
import type { SectionItem, TaskItem } from '../crdt/listDoc';
import { SECTION_DROPDOWN_THRESHOLD } from './TaskComposer';

export interface TaskRowProps {
  task: TaskItem;
  commentCount: number;
  photoCount?: number;
  sections: SectionItem[];
  displayName?: string;
  deviceId?: string;
  canDrag?: boolean;
  isDragging?: boolean;
  dropIndicator?: 'before' | 'after' | null;
  onDragStart?: (taskId: string, e: PointerEvent<HTMLButtonElement>) => void;
  onKeyboardMove?: (taskId: string, direction: 'up' | 'down') => void;
  onToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onSetSection: (id: string, sectionId: string | null) => void;
  onDelete: (id: string) => void;
  onOpenComments: (id: string) => void;
}

export function TaskRow({
  task,
  commentCount,
  photoCount = 0,
  sections,
  displayName,
  deviceId,
  canDrag = false,
  isDragging = false,
  dropIndicator = null,
  onDragStart,
  onKeyboardMove,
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
      const input = inputRef.current;
      if (input) {
        input.focus();
        const end = input.value.length;
        input.setSelectionRange?.(end, end);
        input.scrollIntoView?.({ block: 'nearest' });
      }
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

  const handleFieldBlur = (e: FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (
      suppressBlurRef.current ||
      rowRef.current?.contains(e.relatedTarget as Node | null)
    ) {
      suppressBlurRef.current = false;
      return;
    }
    commit();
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

  const useSectionDropdown = sections.length > SECTION_DROPDOWN_THRESHOLD;
  const isOwnTask = Boolean(task.deviceId && deviceId) && task.deviceId === deviceId;
  const creatorLabel =
    (isOwnTask && displayName?.trim()) || task.author || '';

  const rowClassName = [
    'task-row',
    canDrag && !task.completed ? 'task-row--has-handle' : '',
    isDragging ? 'task-row--dragging' : '',
    dropIndicator === 'before' ? 'task-row--drop-before' : '',
    dropIndicator === 'after' ? 'task-row--drop-after' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li
      className={rowClassName}
      ref={rowRef}
      data-task-id={task.completed ? undefined : task.id}
      data-task-section={task.completed ? undefined : (task.sectionId ?? '')}
    >
      {canDrag && !editing && !task.completed && (
        <button
          type="button"
          className="drag-handle"
          aria-label={`Reorder "${task.title}"`}
          title="Drag to reorder"
          onPointerDown={(e) => onDragStart?.(task.id, e)}
          onDragStart={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              onKeyboardMove?.(task.id, 'up');
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              onKeyboardMove?.(task.id, 'down');
            }
          }}
        >
          <svg width="10" height="14" viewBox="0 0 10 14" fill="none" aria-hidden="true">
            <circle cx="2.5" cy="2.5" r="1.25" fill="currentColor" />
            <circle cx="7.5" cy="2.5" r="1.25" fill="currentColor" />
            <circle cx="2.5" cy="7" r="1.25" fill="currentColor" />
            <circle cx="7.5" cy="7" r="1.25" fill="currentColor" />
            <circle cx="2.5" cy="11.5" r="1.25" fill="currentColor" />
            <circle cx="7.5" cy="11.5" r="1.25" fill="currentColor" />
          </svg>
        </button>
      )}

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
            onBlur={handleFieldBlur}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commit();
              } else if (e.key === 'Escape') {
                setDraft(task.title);
                setEditing(false);
              }
            }}
          />
          {sections.length > 0 &&
            (useSectionDropdown ? (
              <div className="section-select-wrap">
                <label htmlFor={`task-section-${task.id}`} className="sr-only">
                  {`Section for "${task.title}"`}
                </label>
                <select
                  id={`task-section-${task.id}`}
                  className="section-select"
                  value={task.sectionId ?? ''}
                  onPointerDown={() => {
                    suppressBlurRef.current = true;
                  }}
                  onBlur={handleFieldBlur}
                  onChange={(e) => handleAssignSection(e.target.value || null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setDraft(task.title);
                      setEditing(false);
                    }
                  }}
                >
                  <option value="">No section</option>
                  {sections.map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.title}
                    </option>
                  ))}
                </select>
                <svg
                  className="section-select-chevron"
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M3 4.5 6 7.5 9 4.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            ) : (
              <div className="task-section-chips" role="group" aria-label={`Section for "${task.title}"`}>
                <button
                  type="button"
                  className={`section-pill${task.sectionId === null ? ' section-pill--active' : ''}`}
                  aria-pressed={task.sectionId === null}
                  onPointerDown={guardPointerDown}
                  onClick={() => handleAssignSection(null)}
                >
                  No section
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
            ))}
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
          {creatorLabel && (
            <p className="task-edit-creator">
              Added by {creatorLabel}
              {isOwnTask ? ' (you)' : ''}
            </p>
          )}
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

      {photoCount > 0 && (
        <button
          type="button"
          className="task-comment-btn task-comment-btn--has-comments"
          onClick={() => onOpenComments(task.id)}
          aria-label={`Photos on "${task.title}" (${photoCount})`}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect
              x="2.25"
              y="3"
              width="11.5"
              height="10"
              rx="1.75"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <circle cx="5.75" cy="6.25" r="1.1" fill="currentColor" />
            <path
              d="M2.75 11.25 6 8.25l2.5 2.25 1.75-1.6 3 2.6"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className="task-comment-count">{photoCount}</span>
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
