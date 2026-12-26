import { useEffect, useState } from 'react';

export interface VisualViewportState {
  keyboardOpen: boolean;
  hasOffset: boolean;
}

const KEYBOARD_DELTA_THRESHOLD_PX = 120;
const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
]);

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA') return true;
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    keyboardOpen: false,
    hasOffset: false,
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    let lastWidth = Math.round(vv.width);
    let maxHeight = Math.max(Math.round(vv.height), window.innerHeight);
    let prevKeyboardOpen = false;
    let rafId: number | null = null;

    const sync = () => {
      const currentVv = window.visualViewport;
      if (!currentVv || currentVv.scale > 1.01) return;

      const width = Math.round(currentVv.width);
      const height = Math.round(currentVv.height);

      if (Math.abs(width - lastWidth) > 20) {
        lastWidth = width;
        maxHeight = Math.max(height, window.innerHeight);
      } else {
        maxHeight = Math.max(maxHeight, height, window.innerHeight);
      }

      const delta = maxHeight - height;
      const keyboardOpen =
        delta >= KEYBOARD_DELTA_THRESHOLD_PX && isEditableElement(document.activeElement);
      const layoutHeight = Math.max(window.innerHeight, height);
      const rawTop = Math.max(0, Math.round(currentVv.pageTop));
      const maxOffset = Math.max(0, layoutHeight - height);
      const offsetTop = Math.min(rawTop, maxOffset);

      document.documentElement.style.setProperty('--vv-height', `${height}px`);
      document.documentElement.style.setProperty('--vv-top', `${offsetTop}px`);

      if ((window.scrollY !== 0 || window.scrollX !== 0) && currentVv.scale <= 1.01) {
        window.scrollTo(0, 0);
      }

      if (keyboardOpen && !prevKeyboardOpen) {
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement.closest('.app-main')
        ) {
          document.activeElement.scrollIntoView?.({ block: 'nearest' });
        }
      }

      prevKeyboardOpen = keyboardOpen;
      const hasOffset = offsetTop > 0;
      setState((prev) =>
        prev.keyboardOpen === keyboardOpen && prev.hasOffset === hasOffset
          ? prev
          : { keyboardOpen, hasOffset },
      );
    };

    const scheduleSync = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      rafId = requestAnimationFrame(() => {
        rafId = null;
        sync();
      });
    };

    sync();

    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    document.addEventListener('focusin', scheduleSync);
    document.addEventListener('focusout', scheduleSync);

    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      document.removeEventListener('focusin', scheduleSync);
      document.removeEventListener('focusout', scheduleSync);
      document.documentElement.style.removeProperty('--vv-height');
      document.documentElement.style.removeProperty('--vv-top');
    };
  }, []);

  return state;
}
