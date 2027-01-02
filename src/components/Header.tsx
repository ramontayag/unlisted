import { useEffect, useState } from 'react';
import type { RelayStatus } from '../sync/types';

export interface HeaderProps {
  title: string;
  listCount: number;
  completedCount: number;
  totalCount: number;
  isOnline: boolean;
  peerCount: number;
  relayStatuses: RelayStatus[];
  showSectionTrigger?: boolean;
  activeSectionLabel?: string;
  activeSectionCount?: number;
  canUndo?: boolean;
  undoLabel?: string | null;
  onUndo?: () => void;
  onTitleChange: (title: string) => void;
  onOpenLists: () => void;
  onOpenSections?: () => void;
  onOpenSync: () => void;
  onOpenShare: () => void;
}

function deriveSyncPill(
  isOnline: boolean,
  peerCount: number,
  relayStatuses: RelayStatus[],
): { label: string; ledClass: string; showPersonIcon: boolean } {
  const connectedRelays = relayStatuses.filter((r) => r.state === 'connected').length;
  const connectingRelays = relayStatuses.filter((r) => r.state === 'connecting').length;

  if (!isOnline) {
    return { label: 'Offline', ledClass: 'led--slate', showPersonIcon: false };
  }
  if (peerCount > 0) {
    return {
      label: `${peerCount} ${peerCount === 1 ? 'peer' : 'peers'}`,
      ledClass: 'led--emerald',
      showPersonIcon: true,
    };
  }
  if (connectedRelays > 0) {
    return { label: 'Synced', ledClass: 'led--emerald', showPersonIcon: false };
  }
  if (connectingRelays > 0) {
    return { label: 'Syncing…', ledClass: 'led--amber', showPersonIcon: false };
  }
  return { label: 'Saved here', ledClass: 'led--slate', showPersonIcon: false };
}

export function Header({
  title,
  listCount,
  completedCount,
  totalCount,
  isOnline,
  peerCount,
  relayStatuses,
  showSectionTrigger = false,
  activeSectionLabel = 'All',
  activeSectionCount = 0,
  canUndo = false,
  undoLabel = null,
  onUndo,
  onTitleChange,
  onOpenLists,
  onOpenSections,
  onOpenSync,
  onOpenShare,
}: HeaderProps) {
  const [draft, setDraft] = useState(title);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(title);
    }
  }, [title, editing]);

  const commitTitle = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed.length > 0 && trimmed !== title) {
      onTitleChange(trimmed);
    } else {
      setDraft(title);
    }
  };

  const pill = deriveSyncPill(isOnline, peerCount, relayStatuses);
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="header-bar">
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenLists}
            aria-label="Open lists"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="4" cy="4" r="2" fill="var(--signal-orange)" />
              <rect x="8.5" y="2.75" width="5.5" height="2.5" rx="0.75" fill="currentColor" />
              <rect x="2" y="7" width="4" height="2.5" rx="0.75" fill="currentColor" />
              <rect x="8.5" y="7" width="5.5" height="2.5" rx="0.75" fill="currentColor" />
              <rect x="2" y="11.25" width="4" height="2.5" rx="0.75" fill="currentColor" />
              <rect x="8.5" y="11.25" width="5.5" height="2.5" rx="0.75" fill="currentColor" />
            </svg>
            <span className="btn-label">Lists</span>
            {listCount > 0 && <span className="btn-count">{listCount}</span>}
          </button>

          <div className="header-actions">
            {canUndo && onUndo && (
              <button
                type="button"
                className="icon-btn icon-btn--square"
                onClick={onUndo}
                aria-label={undoLabel ? `Undo: ${undoLabel}` : 'Undo last change'}
                title={undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M5.5 4.25 2.5 7.25l3 3"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M3 7.25h6.25a3.5 3.5 0 1 1 0 7H7.5"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}

            <button
              type="button"
              className="status-pill"
              onClick={onOpenSync}
              aria-label={`Sync status: ${pill.label}. Open sync settings.`}
            >
              <span className={`led ${pill.ledClass}`} aria-hidden="true" />
              {pill.showPersonIcon && (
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
              <span className="status-pill-label">{pill.label}</span>
              <svg
                className="status-pill-chevron"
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
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={onOpenShare}
              aria-label="Share list"
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 2.5v7.25M5.25 5.25 8 2.5l2.75 2.75M3.5 9.5v3a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-3"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="btn-label">Share</span>
            </button>
          </div>
        </div>

        <div className="title-row">
          <label htmlFor="list-title-input" className="sr-only">
            List title
          </label>
          <input
            id="list-title-input"
            type="text"
            className="list-title-input"
            value={draft}
            onFocus={() => setEditing(true)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setDraft(title);
                setEditing(false);
                e.currentTarget.blur();
              }
            }}
            placeholder="Untitled list"
            enterKeyHint="done"
          />
          {totalCount > 0 && (
            <span className="progress-counter" aria-label={`${completedCount} of ${totalCount} completed`}>
              {completedCount}/{totalCount}
            </span>
          )}
        </div>

        {showSectionTrigger && onOpenSections && (
          <button
            type="button"
            className="sections-mobile-trigger"
            onClick={onOpenSections}
            aria-label={`Sections: ${activeSectionLabel}. Switch section.`}
          >
            <span className="sections-mobile-trigger-left">
              <span className="led led--orange" aria-hidden="true" />
              <span className="sections-mobile-trigger-label">{activeSectionLabel}</span>
            </span>
            <span className="sections-mobile-trigger-right">
              <span className="sections-mobile-trigger-count">{activeSectionCount}</span>
              <svg
                className="status-pill-chevron"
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
            </span>
          </button>
        )}
      </div>

      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${progressPct}%` }} />
      </div>
    </header>
  );
}
