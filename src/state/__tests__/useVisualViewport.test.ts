// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useVisualViewport } from '../useVisualViewport';

class MockVisualViewport extends EventTarget {
  width = 390;
  height = 844;
  offsetTop = 0;
  pageTop = 0;
  scale = 1;

  emit(type: 'resize' | 'scroll') {
    this.dispatchEvent(new Event(type));
  }
}

describe('useVisualViewport', () => {
  let mockVv: MockVisualViewport;
  let originalVv: VisualViewport | null | undefined;
  let originalInnerHeight: number;
  let scrollToSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockVv = new MockVisualViewport();
    originalVv = window.visualViewport;
    originalInnerHeight = window.innerHeight;
    scrollToSpy = vi.fn();

    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: mockVv,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: 844,
    });
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      writable: true,
      value: scrollToSpy,
    });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    document.documentElement.style.removeProperty('--vv-height');
    document.documentElement.style.removeProperty('--vv-top');
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      writable: true,
      value: originalVv,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    vi.restoreAllMocks();
  });

  it('sets --vv-height and --vv-top on mount, updates on resize/scroll, and cleans up on unmount', () => {
    const { result, unmount } = renderHook(() => useVisualViewport());

    expect(document.documentElement.style.getPropertyValue('--vv-height')).toBe('844px');
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('0px');
    expect(result.current).toEqual({ keyboardOpen: false, hasOffset: false });

    act(() => {
      mockVv.height = 520;
      mockVv.pageTop = 48;
      mockVv.emit('resize');
      mockVv.emit('scroll');
    });

    expect(document.documentElement.style.getPropertyValue('--vv-height')).toBe('520px');
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('48px');
    expect(result.current).toEqual({ keyboardOpen: false, hasOffset: true });

    unmount();
    expect(document.documentElement.style.getPropertyValue('--vv-height')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('');
  });

  it('sets keyboardOpen when a text input is focused and viewport shrinks by >= 120px, then resets', async () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);

    const { result } = renderHook(() => useVisualViewport());

    act(() => {
      input.focus();
      mockVv.height = 500;
      mockVv.emit('resize');
    });
    expect(result.current.keyboardOpen).toBe(true);

    // Restoring height closes keyboard state
    act(() => {
      mockVv.height = 844;
      mockVv.emit('resize');
    });
    expect(result.current.keyboardOpen).toBe(false);

    // Re-open, then blur -> focusout rAF clears keyboardOpen
    act(() => {
      mockVv.height = 500;
      mockVv.emit('resize');
    });
    expect(result.current.keyboardOpen).toBe(true);

    await act(async () => {
      input.blur();
      document.dispatchEvent(new FocusEvent('focusout'));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(result.current.keyboardOpen).toBe(false);
  });

  it('clamps --vv-top to layoutHeight - height during rubber-band overscroll', () => {
    const { result } = renderHook(() => useVisualViewport());

    act(() => {
      mockVv.height = 644;
      // maxOffset = 844 - 644 = 200
      mockVv.pageTop = 320;
      mockVv.emit('scroll');
    });

    expect(document.documentElement.style.getPropertyValue('--vv-height')).toBe('644px');
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('200px');
    expect(result.current.hasOffset).toBe(true);
  });

  it('ignores pinch-zoom (scale > 1.01) without triggering keyboardOpen', () => {
    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);

    const { result } = renderHook(() => useVisualViewport());

    act(() => {
      input.focus();
      mockVv.height = 420;
      mockVv.scale = 1.5;
      mockVv.emit('resize');
    });

    expect(result.current.keyboardOpen).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--vv-height')).toBe('844px');
    expect(document.documentElement.style.getPropertyValue('--vv-top')).toBe('0px');
  });
});
