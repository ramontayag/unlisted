export interface UndoToastProps {
  label: string | null;
  actionLabel?: string;
  onUndo: () => void;
  onDismiss: () => void;
  inline?: boolean;
}

export function UndoToast({
  label,
  actionLabel = 'Undo',
  onUndo,
  onDismiss,
  inline = false,
}: UndoToastProps) {
  if (!label) return null;

  const bar = (
    <div className={`undo-bar${inline ? ' undo-bar--inline' : ''}`} role="status" aria-live="polite">
      <span className="undo-label">{label}</span>
      <button type="button" className="undo-btn" onClick={onUndo}>
        {actionLabel}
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
  );

  if (inline) return bar;

  return <div className="undo-dock">{bar}</div>;
}
