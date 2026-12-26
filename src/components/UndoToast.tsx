export interface UndoToastProps {
  label: string | null;
  onUndo: () => void;
  onDismiss: () => void;
}

export function UndoToast({ label, onUndo, onDismiss }: UndoToastProps) {
  if (!label) return null;

  return (
    <div className="undo-dock">
      <div className="undo-bar" role="status" aria-live="polite">
        <span className="undo-label">{label}</span>
        <button type="button" className="undo-btn" onClick={onUndo}>
          Undo
        </button>
        <button
          type="button"
          className="undo-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss"
        >
          ×
        </button>
      </div>
    </div>
  );
}
