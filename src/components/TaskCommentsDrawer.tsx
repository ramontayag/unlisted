import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { CommentItem, PhotoItem, TaskItem } from '../crdt/listDoc';
import { Drawer } from './Drawer';
import { UndoToast } from './UndoToast';

export interface TaskCommentsDrawerProps {
  open: boolean;
  task: TaskItem | null;
  comments: CommentItem[];
  photos?: PhotoItem[];
  photoUrls?: Record<string, string>;
  syncingPhotoIds?: ReadonlySet<string>;
  peerCount?: number;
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
  onAddPhoto?: (
    taskId: string,
    file: File,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onDeletePhoto?: (photoId: string) => void;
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
  photos = [],
  photoUrls = {},
  syncingPhotoIds,
  peerCount = 0,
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
  onAddPhoto,
  onDeletePhoto,
}: TaskCommentsDrawerProps) {
  const [body, setBody] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeletePhotoId, setConfirmDeletePhotoId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [lightboxPhotoId, setLightboxPhotoId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmDeleteId(null);
      setConfirmDeletePhotoId(null);
      setPhotoError(null);
      setLightboxPhotoId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!lightboxPhotoId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightboxPhotoId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxPhotoId]);

  const handlePhotoSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !task || !onAddPhoto) return;
    setPhotoError(null);
    setAddingPhoto(true);
    try {
      const result = await onAddPhoto(task.id, file);
      if (!result.ok) {
        setPhotoError(result.error);
      }
    } finally {
      setAddingPhoto(false);
    }
  };

  const lightboxPhoto =
    lightboxPhotoId !== null
      ? (photos.find((p) => p.id === lightboxPhotoId) ?? null)
      : null;
  const lightboxUrl = lightboxPhoto ? photoUrls[lightboxPhoto.id] : undefined;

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

          {onAddPhoto && (
            <div className="panel-section">
              <div className="photo-section-header">
                <span className="section-label">
                  {photos.length > 0 ? `Photos (${photos.length})` : 'Photos'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label="Choose photo"
                  onChange={(e) => void handlePhotoSelect(e)}
                />
                <button
                  type="button"
                  className="text-action"
                  disabled={addingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {addingPhoto ? 'Adding…' : '+ Add photo'}
                </button>
              </div>
              {photoError && <p className="error-text">{photoError}</p>}
              {photos.length > 0 && (
                <ul className="photo-grid">
                  {photos.map((photo) => {
                    const url = photoUrls[photo.id];
                    const isOwn = photo.deviceId === deviceId;
                    const authorLabel =
                      (isOwn && trimmedLiveDisplayName) ||
                      photo.author ||
                      (isOwn ? defaultDisplayName : 'Peer');
                    const isSyncing =
                      !url && (Boolean(syncingPhotoIds?.has(photo.id)) || peerCount > 0);
                    const isConfirming = confirmDeletePhotoId === photo.id;
                    return (
                      <li key={photo.id} className="photo-card">
                        {url ? (
                          <button
                            type="button"
                            className="photo-thumb-btn"
                            onClick={() => setLightboxPhotoId(photo.id)}
                            aria-label={`View photo by ${authorLabel}`}
                          >
                            <img
                              className="photo-thumb-img"
                              src={url}
                              alt={`Photo on ${task.title}`}
                              loading="lazy"
                            />
                          </button>
                        ) : (
                          <div className="photo-placeholder" role="status">
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 16 16"
                              fill="none"
                              aria-hidden="true"
                            >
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
                            <span className="photo-placeholder-label">
                              {isSyncing ? 'Syncing…' : 'Waiting for peer'}
                            </span>
                          </div>
                        )}
                        <div className="photo-card-footer">
                          <span className="photo-card-meta">
                            {authorLabel}
                            {photo.createdAt > 0
                              ? ` · ${formatCommentTime(photo.createdAt)}`
                              : ''}
                          </span>
                          {onDeletePhoto && (
                            <button
                              type="button"
                              className="photo-delete-btn"
                              onClick={() =>
                                setConfirmDeletePhotoId((prev) =>
                                  prev === photo.id ? null : photo.id,
                                )
                              }
                              aria-label="Delete photo"
                              aria-expanded={isConfirming}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        {isConfirming && onDeletePhoto && (
                          <div
                            className="inline-confirm"
                            role="group"
                            aria-label="Confirm deleting photo"
                          >
                            <span className="inline-confirm-text">Delete?</span>
                            <div className="inline-confirm-actions">
                              <button
                                type="button"
                                className="text-action"
                                onClick={() => setConfirmDeletePhotoId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="text-action text-action--danger"
                                aria-label="Confirm delete photo"
                                onClick={() => {
                                  setConfirmDeletePhotoId(null);
                                  if (lightboxPhotoId === photo.id) {
                                    setLightboxPhotoId(null);
                                  }
                                  onDeletePhoto(photo.id);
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
              )}
            </div>
          )}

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

          {lightboxPhoto && lightboxUrl && (
            <div
              className="photo-lightbox-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Photo preview"
              onClick={() => setLightboxPhotoId(null)}
            >
              <div
                className="photo-lightbox-panel"
                onClick={(e) => e.stopPropagation()}
              >
                <img
                  className="photo-lightbox-img"
                  src={lightboxUrl}
                  alt={`Photo on ${task.title}`}
                />
                <div className="photo-lightbox-bar">
                  <span className="photo-lightbox-meta">
                    {lightboxPhoto.author || 'Peer'}
                    {lightboxPhoto.createdAt > 0
                      ? ` · ${formatCommentTime(lightboxPhoto.createdAt)}`
                      : ''}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary btn-inline"
                    onClick={() => setLightboxPhotoId(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </Drawer>
  );
}
