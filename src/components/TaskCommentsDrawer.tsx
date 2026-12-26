import { useState, type FormEvent } from 'react';
import type { CommentItem, TaskItem } from '../crdt/listDoc';
import { Drawer } from './Drawer';

export interface TaskCommentsDrawerProps {
  open: boolean;
  task: TaskItem | null;
  comments: CommentItem[];
  displayName: string;
  deviceId: string;
  onClose: () => void;
  onDisplayNameChange: (name: string) => void;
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
  deviceId,
  onClose,
  onDisplayNameChange,
  onAddComment,
  onDeleteComment,
}: TaskCommentsDrawerProps) {
  const [body, setBody] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!task) return;
    const trimmed = body.trim();
    if (!trimmed) return;
    onAddComment(task.id, trimmed);
    setBody('');
  };

  return (
    <Drawer open={open && task !== null} title="Comments" onClose={onClose}>
      {task && (
        <>
          <div className="panel-section">
            <p className="comment-task-context">{task.title}</p>
            <label htmlFor="comment-author-input" className="sr-only">
              Your name (optional)
            </label>
            <input
              id="comment-author-input"
              type="text"
              className="field-input"
              placeholder="Your name (optional)"
              value={displayName}
              onChange={(e) => onDisplayNameChange(e.target.value)}
              autoCapitalize="words"
              enterKeyHint="done"
            />
          </div>

          <div className="panel-section">
            {comments.length > 0 ? (
              <ul className="comment-list">
                {comments.map((comment) => {
                  const isOwn = comment.deviceId === deviceId;
                  const authorLabel = comment.author || (isOwn ? 'You' : 'Peer');
                  return (
                    <li key={comment.id} className="comment-item">
                      <div className="comment-content">
                        <div className="comment-meta">
                          <span className="comment-author">{authorLabel}</span>
                          <span className="comment-time">
                            {formatCommentTime(comment.createdAt)}
                          </span>
                        </div>
                        <p className="comment-body">{comment.body}</p>
                      </div>
                      <button
                        type="button"
                        className="task-delete-btn"
                        onClick={() => onDeleteComment(comment.id)}
                        aria-label={`Delete comment "${comment.body}"`}
                      >
                        ×
                      </button>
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
