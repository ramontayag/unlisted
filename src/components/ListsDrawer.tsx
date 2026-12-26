import { useState, type FormEvent } from 'react';
import type { ListIndexEntry } from '../storage/listIndex';
import { Drawer } from './Drawer';

export interface ListsDrawerProps {
  open: boolean;
  lists: ListIndexEntry[];
  activeListId: string | null;
  relayCount: number;
  onClose: () => void;
  onCreateNew: () => Promise<void>;
  onSelectList: (entry: ListIndexEntry) => Promise<void>;
  onOpenSecret: (input: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onForgetList: (id: string) => Promise<void>;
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
  activeListId,
  relayCount,
  onClose,
  onCreateNew,
  onSelectList,
  onOpenSecret,
  onForgetList,
  onOpenSync,
}: ListsDrawerProps) {
  const [joinOpen, setJoinOpen] = useState(false);
  const [secretInput, setSecretInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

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

      <div className="panel-section">
        <span className="section-label">On this device ({lists.length})</span>
        {lists.length > 0 ? (
          <ul className="switcher-list">
            {lists.map((entry) => {
              const isActive = entry.id === activeListId;
              return (
                <li key={entry.id} className="switcher-item">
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
                      <span className="switcher-name">{entry.title || 'Untitled list'}</span>
                      <span className="switcher-time">
                        {isActive ? 'Active · ' : ''}
                        {formatRelativeTime(entry.lastOpenedAt)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="switcher-remove"
                    onClick={() => void onForgetList(entry.id)}
                    aria-label={`Remove "${entry.title || 'Untitled list'}" from device`}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="helper-text">No saved lists yet.</p>
        )}
      </div>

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
