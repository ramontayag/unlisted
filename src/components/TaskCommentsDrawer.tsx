import { useEffect, useState, type FormEvent } from 'react';
import type { CommentItem, TaskItem } from '../crdt/listDoc';
import { Drawer } from './Drawer';
import { UndoToast } from './UndoToast';

export interface TaskCommentsDrawerProps {
  open: boolean;
  task: TaskItem | null;
  comments: CommentItem[];
  displayName: string;
  defaultDisplayName: string;
  deviceId: string;
  undoLabel: string | null;
  onUndoDeleteComment: () => void;
  onDismissUndo: () => void;
  onClose: () => void;
  onDisplayNameChange: (name: string) => void;
  onCommitDisplayName: (name?: string) => void;
  onRandomizeDisplayName: () => void;
  onAddComment: (taskId: string, body: string) => void;
  onDeleteComment: (commentId: string) => void;
}

function formatCommentTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function TaskCommentsDrawer({
  open,
  task,
  comments,
  displayName,
  defaultDisplayName,
  deviceId,
  undoLabel,
  onUndoDeleteComment,
  onDismissUndo,
  onClose,
  onDisplayNameChange,
  onCommitDisplayName,
  onRandomizeDisplayName,
  onAddComment,
  onDeleteComment,
}: TaskCommentsDrawerProps) {
  const [body, setBody] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
    }
  }, [open]);

  const handleClose = () => {
    onCommitDisplayName();
    onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!task) return;
    const trimmed = body.trim();
    if (!trimmed) return;
    onAddComment(task.id, trimmed);
    setBody('');
  };

  const isOwnTask = Boolean(task?.deviceId) && task?.deviceId === deviceId;
  const trimmedLiveDisplayName = displayName.trim();
  const taskAuthorLabel = task
    ? (isOwnTask && trimmedLiveDisplayName) ||
      task.author ||
      (isOwnTask ? defaultDisplayName : '')
    : '';

  return (
    <Drawer open={open && task !== null} title="Comments" onClose={handleClose}>
      {task && (
        <>
          <div className="panel-section">
            <div className="comment-task-header">
              <p className="comment-task-context">{task.title}</p>
              {taskAuthorLabel && (
                <p className="comment-task-creator">
                  {`Added by ${taskAuthorLabel}${isOwnTask ? ' (you)' : ''}${
                    task.createdAt > 0 ? ` · ${formatCommentTime(task.createdAt)}` : ''
                  }`}
                </p>
              )}
            </div>
            <label htmlFor="comment-author-input" className="section-label">
              Your name
            </label>
            <div className="inline-form">
              <input
                id="comment-author-input"
                type="text"
                className="field-input"
                placeholder={defaultDisplayName}
                value={displayName}
                maxLength={40}
                onChange={(e) => onDisplayNameChange(e.target.value)}
                onBlur={(e) => {
                  if (
                    !(
                      e.relatedTarget instanceof HTMLElement &&
                      e.relatedTarget.dataset.randomizeName === 'true'
                    )
                  ) {
                    onCommitDisplayName(e.target.value);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    onCommitDisplayName(e.currentTarget.value);
                    e.currentTarget.blur();
                  }
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
              />
              <button
                type="button"
                className="icon-btn icon-btn--square"
                data-randomize-name="true"
                onClick={onRandomizeDisplayName}
                aria-label="New random name"
                title="New random name"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M13 8a5 5 0 1 1-1.46-3.54"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M13 2.5v3h-3"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>

          <UndoToast
            inline
            label={undoLabel}
            onUndo={onUndoDeleteComment}
            onDismiss={onDismissUndo}
          />

          <div className="panel-section">
            {comments.length > 0 ? (
              <ul className="comment-list">
                {comments.map((comment) => {
                  const isOwn = comment.deviceId === deviceId;
                  const trimmedLive = displayName.trim();
                  const authorLabel =
                    (isOwn && trimmedLive) ||
                    comment.author ||
                    (isOwn ? defaultDisplayName : 'Peer');
                  const isConfirming = confirmDeleteId === comment.id;
                  return (
                    <li key={comment.id} className="comment-item">
                      <div className="comment-row">
                        <div className="comment-content">
                          <div className="comment-meta">
                            <span className="comment-author">{authorLabel}</span>
                            {isOwn && <span className="comment-self">you</span>}
                            <span className="comment-time">
                              {formatCommentTime(comment.createdAt)}
                            </span>
                          </div>
                          <p className="comment-body">{comment.body}</p>
                        </div>
                        <button
                          type="button"
                          className="task-delete-btn"
                          onClick={() =>
                            setConfirmDeleteId((prev) =>
                              prev === comment.id ? null : comment.id,
                            )
                          }
                          aria-label={`Delete comment "${comment.body}"`}
                          aria-expanded={isConfirming}
                        >
                          ×
                        </button>
                      </div>
                      {isConfirming && (
                        <div
                          className="inline-confirm"
                          role="group"
                          aria-label={`Confirm deleting comment "${comment.body}"`}
                        >
                          <span className="inline-confirm-text">
                            Delete this comment?
                          </span>
                          <div className="inline-confirm-actions">
                            <button
                              type="button"
                              className="text-action"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="text-action text-action--danger"
                              aria-label={`Confirm delete comment "${comment.body}"`}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteComment(comment.id);
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="helper-text">No comments yet.</p>
            )}
          </div>

          <form className="comment-composer" onSubmit={handleSubmit}>
            <label htmlFor="new-comment-input" className="sr-only">
              Add a comment
            </label>
            <input
              id="new-comment-input"
              type="text"
              className="field-input"
              placeholder="Add a comment…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              autoCapitalize="sentences"
              enterKeyHint="send"
            />
            <button
              type="submit"
              className="btn-primary btn-inline"
              disabled={body.trim().length === 0}
            >
              Send
            </button>
          </form>
        </>
      )}
    </Drawer>
  );
}
