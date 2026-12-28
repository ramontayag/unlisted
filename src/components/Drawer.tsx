import { useEffect, type ReactNode } from 'react';
import { isEditorInteraction } from '../../graphical/interaction-boundary';

export interface DrawerProps {
  open: boolean;
  title: string;
  side?: 'right' | 'left';
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({
  open,
  title,
  side = 'right',
  onClose,
  children,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditorInteraction(e)) return;
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`drawer-backdrop${side === 'left' ? ' drawer-backdrop--left' : ''}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`drawer-panel${side === 'left' ? ' drawer-panel--left' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="drawer-handle" aria-hidden="true" />
        <div className="drawer-header">
          <h2 className="drawer-title">{title}</h2>
          <button
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label={`Close ${title}`}
          >
            ×
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </div>
    </div>
  );
}
