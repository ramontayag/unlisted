import { useEffect, useState, type FormEvent } from 'react';
import type { ListIndexEntry } from '../storage/listIndex';
import { Drawer } from './Drawer';
import { UndoToast } from './UndoToast';

export interface ListsDrawerProps {
  open: boolean;
  lists: ListIndexEntry[];
  removedLists: ListIndexEntry[];
  activeListId: string | null;
  relayCount: number;
  undoLabel: string | null;
  onUndoRemove: () => void;
  onDismissUndo: () => void;
  onClose: () => void;
  onCreateNew: () => Promise<void>;
  onSelectList: (entry: ListIndexEntry) => Promise<void>;
  onOpenSecret: (input: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onForgetList: (id: string) => Promise<void>;
  onRestoreList: (id: string) => Promise<void>;
  onPermanentlyDeleteList: (id: string) => Promise<void>;
  onOpenSync: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function ListsDrawer({
  open,
  lists,
  removedLists,
  activeListId,
  relayCount,
  undoLabel,
  onUndoRemove,
  onDismissUndo,
  onClose,
  onCreateNew,
  onSelectList,
  onOpenSecret,
  onForgetList,
  onRestoreList,
  onPermanentlyDeleteList,
  onOpenSync,
}: ListsDrawerProps) {
  const [joinOpen, setJoinOpen] = useState(false);
  const [secretInput, setSecretInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removedOpen, setRemovedOpen] = useState(false);
  const [confirmDeleteForeverId, setConfirmDeleteForeverId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmRemoveId(null);
      setConfirmDeleteForeverId(null);
      setRemovedOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (removedLists.length === 0) {
      setRemovedOpen(false);
      setConfirmDeleteForeverId(null);
    }
  }, [removedLists.length]);

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const result = await onOpenSecret(secretInput);
    if (!result.ok) {
      setJoinError(result.error);
      return;
    }
    setSecretInput('');
    setJoinOpen(false);
    onClose();
  };

  return (
    <Drawer open={open} title="Lists" onClose={onClose}>
      <div className="panel-section">
        <button
          type="button"
          className="btn-primary"
          onClick={async () => {
            await onCreateNew();
            onClose();
          }}
        >
          + New list
        </button>
      </div>

      <UndoToast
        inline
        label={undoLabel}
        onUndo={onUndoRemove}
        onDismiss={onDismissUndo}
      />

      <div className="panel-section">
        <span className="section-label">On this device ({lists.length})</span>
        {lists.length > 0 ? (
          <ul className="switcher-list">
            {lists.map((entry) => {
              const isActive = entry.id === activeListId;
              const isConfirming = confirmRemoveId === entry.id;
              const displayTitle = entry.title || 'Untitled list';
              return (
                <li
                  key={entry.id}
                  className={`switcher-item${isConfirming ? ' switcher-item--confirming' : ''}`}
                >
                  <div className="switcher-row">
                    <button
                      type="button"
                      className="switcher-item-btn"
                      onClick={async () => {
                        await onSelectList(entry);
                        onClose();
                      }}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      <span
                        className={`led ${isActive ? 'led--orange' : 'led--slate'}`}
                        aria-hidden="true"
                      />
                      <span className="switcher-meta">
                        <span className="switcher-name">{displayTitle}</span>
                        <span className="switcher-time">
                          {isActive ? 'Active · ' : ''}
                          {formatRelativeTime(entry.lastOpenedAt)}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="switcher-remove"
                      onClick={() =>
                        setConfirmRemoveId((prev) => (prev === entry.id ? null : entry.id))
                      }
                      aria-label={`Remove "${displayTitle}" from device`}
                      aria-expanded={isConfirming}
                    >
                      ×
                    </button>
                  </div>
                  {isConfirming && (
                    <div className="inline-confirm" role="group" aria-label={`Confirm removing "${displayTitle}"`}>
                      <span className="inline-confirm-text">
                        Remove from your lists? You can restore it below.
                      </span>
                      <div className="inline-confirm-actions">
                        <button
                          type="button"
                          className="text-action"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="text-action text-action--danger"
                          aria-label={`Confirm remove "${displayTitle}" from device`}
                          onClick={async () => {
                            setConfirmRemoveId(null);
                            await onForgetList(entry.id);
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="helper-text">No saved lists yet.</p>
        )}
      </div>

      {removedLists.length > 0 && (
        <div className="panel-section">
          <button
            type="button"
            className="disclosure-toggle"
            aria-expanded={removedOpen}
            onClick={() => setRemovedOpen((prev) => !prev)}
          >
            <span className="disclosure-title">
              Recently removed ({removedLists.length})
            </span>
            <svg
              className={`disclosure-chevron${removedOpen ? ' disclosure-chevron--open' : ''}`}
              width="14"
              height="14"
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
          </button>

          {removedOpen && (
            <ul className="switcher-list">
              {removedLists.map((entry) => {
                const displayTitle = entry.title || 'Untitled list';
                const isConfirming = confirmDeleteForeverId === entry.id;
                return (
                  <li
                    key={entry.id}
                    className={`switcher-item${isConfirming ? ' switcher-item--confirming' : ''}`}
                  >
                    <div className="switcher-row">
                      <div className="switcher-removed-meta">
                        <span className="switcher-name">{displayTitle}</span>
                        <span className="switcher-time">
                          Removed {formatRelativeTime(entry.removedAt ?? entry.lastOpenedAt)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="text-action switcher-restore-btn"
                        aria-label={`Restore "${displayTitle}"`}
                        onClick={() => {
                          setConfirmDeleteForeverId(null);
                          void onRestoreList(entry.id);
                        }}
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        className="switcher-remove"
                        aria-label={`Delete "${displayTitle}" permanently`}
                        aria-expanded={isConfirming}
                        onClick={() =>
                          setConfirmDeleteForeverId((prev) =>
                            prev === entry.id ? null : entry.id,
                          )
                        }
                      >
                        ×
                      </button>
                    </div>
                    {isConfirming && (
                      <div
                        className="inline-confirm"
                        role="group"
                        aria-label={`Confirm permanently deleting "${displayTitle}"`}
                      >
                        <span className="inline-confirm-text">
                          Delete from this device permanently?
                        </span>
                        <div className="inline-confirm-actions">
                          <button
                            type="button"
                            className="text-action"
                            onClick={() => setConfirmDeleteForeverId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="text-action text-action--danger"
                            aria-label={`Confirm delete "${displayTitle}" permanently`}
                            onClick={async () => {
                              setConfirmDeleteForeverId(null);
                              await onPermanentlyDeleteList(entry.id);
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
        <button
          type="button"
          className="text-action text-action--flush"
          onClick={() => setJoinOpen((prev) => !prev)}
        >
          {joinOpen ? 'Cancel' : 'Join with a link…'}
        </button>

        {joinOpen && (
          <form className="panel-section" onSubmit={handleJoinSubmit}>
            <div className="inline-form">
              <label htmlFor="open-secret-input" className="sr-only">
                List link
              </label>
              <input
                id="open-secret-input"
                type="text"
                className="field-input field-input--mono"
                data-graphical-private
                placeholder="Paste a list link"
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                enterKeyHint="go"
              />
              <button type="submit" className="btn-secondary btn-inline">
                Open
              </button>
            </div>
            {joinError && <p className="error-text">{joinError}</p>}
          </form>
        )}
      </div>

      <div className="panel-section">
        <button
          type="button"
          className="lists-sync-btn"
          onClick={() => {
            onOpenSync();
          }}
        >
          <span>Sync &amp; relays</span>
          <span className="lists-sync-meta">
            <span>
              {relayCount > 0
                ? `${relayCount} ${relayCount === 1 ? 'relay' : 'relays'}`
                : 'Off'}
            </span>
            <span aria-hidden="true">›</span>
          </span>
        </button>
      </div>
    </Drawer>
  );
}
