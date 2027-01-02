import { useEffect } from 'react';
import { isEditorInteraction } from '../../graphical/interaction-boundary';

export interface ShakeUndoDialogProps {
  open: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
  onClose: () => void;
}

export function ShakeUndoDialog({
  open,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  onUndo,
  onRedo,
  onClose,
}: ShakeUndoDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditorInteraction(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || (!canUndo && !canRedo)) return null;

  const heading =
    canUndo && canRedo ? 'Undo or Redo' : canUndo ? 'Undo' : 'Redo';
  const detail = canUndo
    ? (undoLabel ?? 'Revert the last change.')
    : (redoLabel ?? 'Reapply the undone change.');

  return (
    <div
      className="shake-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="shake-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="shake-undo-title"
        aria-describedby="shake-undo-desc"
      >
        <h2 id="shake-undo-title" className="shake-dialog-title">
          {heading}
        </h2>
        <p id="shake-undo-desc" className="shake-dialog-copy">
          {detail}
        </p>
        <div className="shake-dialog-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          {canRedo && (
            <button
              type="button"
              className={canUndo ? 'btn-secondary' : 'btn-primary'}
              onClick={() => {
                onRedo();
                onClose();
              }}
            >
              Redo
            </button>
          )}
          {canUndo && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                onUndo();
                onClose();
              }}
            >
              Undo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
