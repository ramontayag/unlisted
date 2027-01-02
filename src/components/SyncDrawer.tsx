import { useEffect, useState, type FormEvent } from 'react';
import type { MotionPermissionState } from '../state/useShakeToUndo';
import type { StoragePersistenceStatus } from '../storage/persist';
import { SUGGESTED_PUBLIC_RELAYS } from '../storage/settings';
import type { RelayStatus } from '../sync/types';
import { Drawer } from './Drawer';
import { UndoToast } from './UndoToast';

export interface SyncDrawerProps {
  open: boolean;
  isOnline: boolean;
  peerCount: number;
  relayUrls: string[];
  relayStatuses: RelayStatus[];
  storageStatus: StoragePersistenceStatus;
  notificationsSupported: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  notificationsEnabled: boolean;
  shakeSupported: boolean;
  shakeToUndoEnabled: boolean;
  motionPermission: MotionPermissionState;
  undoLabel: string | null;
  onUndoRemoveRelay: () => void;
  onDismissUndo: () => void;
  onClose: () => void;
  onToggleNotifications: () => Promise<void>;
  onToggleShakeToUndo: () => Promise<void>;
  onSendTestNotification: () => Promise<boolean>;
  onAddRelay: (input: string) => { ok: true } | { ok: false; error: string };
  onUpdateRelay: (
    previousUrl: string,
    nextInput: string,
  ) => { ok: true } | { ok: false; error: string };
  onRemoveRelay: (url: string) => void;
}

function relayLedClass(state: RelayStatus['state']): string {
  if (state === 'connected') return 'led--emerald';
  if (state === 'connecting') return 'led--amber';
  return 'led--slate';
}

function relayStateLabel(state: RelayStatus['state']): string {
  if (state === 'connected') return 'Connected';
  if (state === 'connecting') return 'Connecting';
  return 'Unreachable';
}

export function SyncDrawer({
  open,
  isOnline,
  peerCount,
  relayUrls,
  relayStatuses,
  storageStatus,
  notificationsSupported,
  notificationPermission,
  notificationsEnabled,
  shakeSupported,
  shakeToUndoEnabled,
  motionPermission,
  undoLabel,
  onUndoRemoveRelay,
  onDismissUndo,
  onClose,
  onToggleNotifications,
  onToggleShakeToUndo,
  onSendTestNotification,
  onAddRelay,
  onUpdateRelay,
  onRemoveRelay,
}: SyncDrawerProps) {
  const [relaysOpen, setRelaysOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingUrl, setEditingUrl] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmRemoveUrl, setConfirmRemoveUrl] = useState<string | null>(null);
  const [testNotice, setTestNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmRemoveUrl(null);
    }
  }, [open]);

  const statusMap = new Map(relayStatuses.map((s) => [s.url, s]));
  const reachableCount = relayStatuses.filter((s) => s.state === 'connected').length;
  const connectingCount = relayStatuses.filter((s) => s.state === 'connecting').length;

  let backgroundSyncLabel = 'Off';
  let backgroundSyncLed = 'led--slate';
  if (relayUrls.length > 0) {
    if (reachableCount > 0) {
      backgroundSyncLabel = `On · ${reachableCount} ${reachableCount === 1 ? 'relay' : 'relays'}`;
      backgroundSyncLed = 'led--emerald';
    } else if (connectingCount > 0) {
      backgroundSyncLabel = 'Connecting…';
      backgroundSyncLed = 'led--amber';
    } else {
      backgroundSyncLabel = 'Unavailable';
      backgroundSyncLed = 'led--slate';
    }
  }

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const result = onAddRelay(urlInput);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setUrlInput('');
  };

  const startEdit = (url: string) => {
    setConfirmRemoveUrl(null);
    setEditingUrl(url);
    setEditDraft(url);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingUrl(null);
    setEditDraft('');
    setEditError(null);
  };

  const handleSaveEdit = (e: FormEvent, previousUrl: string) => {
    e.preventDefault();
    setEditError(null);
    const result = onUpdateRelay(previousUrl, editDraft);
    if (!result.ok) {
      setEditError(result.error);
      return;
    }
    cancelEdit();
  };

  const remainingSuggestions = SUGGESTED_PUBLIC_RELAYS.filter(
    (url) => !relayUrls.includes(url),
  );

  return (
    <Drawer open={open} title="Sync" onClose={onClose}>
      <div className="panel-section">
        <div className="status-summary">
          <div className="status-summary-row">
            <span className="status-summary-key">Device</span>
            <span className="status-summary-val">
              <span
                className={`led ${isOnline ? 'led--emerald' : 'led--slate'}`}
                aria-hidden="true"
              />
              {isOnline ? 'Saved on this device' : 'Offline'}
            </span>
          </div>

          <div className="status-summary-row">
            <span className="status-summary-key">Live peers</span>
            <span className="status-summary-val">
              <span
                className={`led ${peerCount > 0 ? 'led--emerald' : 'led--slate'}`}
                aria-hidden="true"
              />
              {peerCount > 0 && (
                <svg
                  className="status-pill-person"
                  width="13"
                  height="13"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle cx="8" cy="5.25" r="2.75" stroke="currentColor" strokeWidth="1.5" />
                  <path
                    d="M3 13.5c.6-2.4 2.55-3.75 5-3.75s4.4 1.35 5 3.75"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              )}
              {peerCount === 0
                ? '0 connected'
                : `${peerCount} ${peerCount === 1 ? 'peer' : 'peers'} connected`}
            </span>
          </div>

          <div className="status-summary-row">
            <span className="status-summary-key">Background sync</span>
            <span className="status-summary-val">
              <span className={`led ${backgroundSyncLed}`} aria-hidden="true" />
              {backgroundSyncLabel}
            </span>
          </div>
        </div>

        {storageStatus !== 'persisted' && (
          <p className="helper-text">
            Add to Home Screen to keep lists saved long-term.
          </p>
        )}
      </div>

      <div className="panel-section">
        <div className="status-summary">
          <div className="status-summary-row">
            <span className="status-summary-key">Notifications</span>
            <button
              type="button"
              role="switch"
              aria-checked={notificationsEnabled}
              aria-label="Notifications"
              className={`notif-switch${notificationsEnabled ? ' notif-switch--on' : ''}`}
              disabled={!notificationsSupported || notificationPermission === 'denied'}
              onClick={() => {
                setTestNotice(null);
                void onToggleNotifications();
              }}
            >
              <span className="notif-switch-thumb" aria-hidden="true" />
            </button>
          </div>
          {shakeSupported && (
            <div className="status-summary-row">
              <span className="status-summary-key">Shake to undo</span>
              <button
                type="button"
                role="switch"
                aria-checked={shakeToUndoEnabled}
                aria-label="Shake to undo"
                className={`notif-switch${shakeToUndoEnabled ? ' notif-switch--on' : ''}`}
                disabled={motionPermission === 'denied'}
                onClick={() => {
                  void onToggleShakeToUndo();
                }}
              >
                <span className="notif-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
        {notificationsEnabled && (
          <button
            type="button"
            className="text-action text-action--flush"
            onClick={async () => {
              const sent = await onSendTestNotification();
              setTestNotice(sent ? 'Test sent' : 'Blocked by browser');
              setTimeout(() => setTestNotice(null), 2500);
            }}
          >
            {testNotice ?? 'Send test notification'}
          </button>
        )}
        {!notificationsSupported && (
          <p className="helper-text">
            Install to your Home Screen to enable notifications.
          </p>
        )}
        {notificationsSupported && notificationPermission === 'denied' && (
          <p className="helper-text">
            Notifications are blocked in your browser settings.
          </p>
        )}
        {shakeSupported && motionPermission === 'denied' && (
          <p className="helper-text">
            Motion access is blocked in your browser settings.
          </p>
        )}
      </div>

      <div className="panel-section">
        <button
          type="button"
          className="disclosure-toggle"
          aria-expanded={relaysOpen}
          onClick={() => setRelaysOpen((prev) => !prev)}
        >
          <span className="disclosure-title">
            <span>Sync relays</span>
            {relayUrls.length > 0 && <span className="btn-count">{relayUrls.length}</span>}
          </span>
          <svg
            className={`disclosure-chevron${relaysOpen ? ' disclosure-chevron--open' : ''}`}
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

        {relaysOpen && (
          <div className="panel-section">
            <UndoToast
              inline
              label={undoLabel}
              onUndo={onUndoRemoveRelay}
              onDismiss={onDismissUndo}
            />

            <form className="inline-form" onSubmit={handleAdd}>
              <label htmlFor="relay-url-input" className="sr-only">
                Relay WebSocket URL
              </label>
              <input
                id="relay-url-input"
                type="text"
                inputMode="url"
                enterKeyHint="done"
                className="field-input field-input--mono"
                placeholder="wss://relay.example.com"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (error) setError(null);
                }}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
              <button type="submit" className="btn-secondary btn-inline">
                Add
              </button>
            </form>
            {error && <p className="error-text">{error}</p>}

            {relayUrls.length > 0 && (
              <ul className="relay-list">
                {relayUrls.map((url) => {
                  const status = statusMap.get(url) ?? { url, state: 'connecting' as const };
                  const isEditing = editingUrl === url;
                  const isConfirming = confirmRemoveUrl === url;
                  return (
                    <li
                      key={url}
                      className={`relay-row${isConfirming ? ' relay-row--confirming' : ''}`}
                    >
                      {isEditing ? (
                        <form
                          className="relay-edit-form"
                          onSubmit={(e) => handleSaveEdit(e, url)}
                        >
                          <label htmlFor={`edit-relay-${url}`} className="sr-only">
                            Edit relay URL
                          </label>
                          <input
                            id={`edit-relay-${url}`}
                            type="text"
                            inputMode="url"
                            enterKeyHint="done"
                            className="field-input field-input--mono"
                            value={editDraft}
                            onChange={(e) => {
                              setEditDraft(e.target.value);
                              if (editError) setEditError(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') cancelEdit();
                            }}
                            autoFocus
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                          />
                          <div className="relay-edit-actions">
                            <button type="submit" className="btn-secondary btn-inline">
                              Save
                            </button>
                            <button
                              type="button"
                              className="text-action"
                              onClick={cancelEdit}
                            >
                              Cancel
                            </button>
                          </div>
                          {editError && <p className="error-text">{editError}</p>}
                        </form>
                      ) : (
                        <>
                          <div className="relay-row-main">
                            <span
                              className={`led ${relayLedClass(status.state)}`}
                              aria-hidden="true"
                            />
                            <button
                              type="button"
                              className="relay-info-btn"
                              onClick={() => startEdit(url)}
                              title="Tap to edit relay URL"
                            >
                              <span className="relay-url">{url}</span>
                              <span className="relay-state">{relayStateLabel(status.state)}</span>
                            </button>
                            <button
                              type="button"
                              className="relay-edit-btn"
                              onClick={() => startEdit(url)}
                              aria-label={`Edit relay ${url}`}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="task-delete-btn"
                              onClick={() =>
                                setConfirmRemoveUrl((prev) => (prev === url ? null : url))
                              }
                              aria-label={`Remove relay ${url}`}
                              aria-expanded={isConfirming}
                            >
                              ×
                            </button>
                          </div>
                          {isConfirming && (
                            <div
                              className="inline-confirm"
                              role="group"
                              aria-label={`Confirm removing relay ${url}`}
                            >
                              <span className="inline-confirm-text">
                                Remove this relay?
                              </span>
                              <div className="inline-confirm-actions">
                                <button
                                  type="button"
                                  className="text-action"
                                  onClick={() => setConfirmRemoveUrl(null)}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  className="text-action text-action--danger"
                                  aria-label={`Confirm remove relay ${url}`}
                                  onClick={() => {
                                    setConfirmRemoveUrl(null);
                                    if (editingUrl === url) cancelEdit();
                                    onRemoveRelay(url);
                                  }}
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {remainingSuggestions.length > 0 && (
              <div className="panel-section panel-subsection">
                <span className="section-label">Public relays</span>
                <div className="chip-row">
                  {remainingSuggestions.map((url) => (
                    <button
                      key={url}
                      type="button"
                      className="btn-chip"
                      onClick={() => {
                        setError(null);
                        onAddRelay(url);
                      }}
                    >
                      + {url.replace('wss://', '')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <p className="helper-text">
              Relays sync your lists even when devices aren&apos;t open at the same time.
              Everything is encrypted before leaving your device.
            </p>
          </div>
        )}
      </div>
    </Drawer>
  );
}
