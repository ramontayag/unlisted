// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isShakeSupported,
  needsMotionPermission,
  requestMotionPermission,
  useShakeToUndo,
} from '../useShakeToUndo';

function dispatchMotion(init: {
  acceleration?: { x: number | null; y: number | null; z: number | null } | null;
  accelerationIncludingGravity?: {
    x: number | null;
    y: number | null;
    z: number | null;
  } | null;
}) {
  const event = new Event('devicemotion') as DeviceMotionEvent;
  Object.defineProperty(event, 'acceleration', {
    configurable: true,
    value: init.acceleration ?? null,
  });
  Object.defineProperty(event, 'accelerationIncludingGravity', {
    configurable: true,
    value: init.accelerationIncludingGravity ?? null,
  });
  window.dispatchEvent(event);
}

describe('useShakeToUndo', () => {
  const originalDeviceMotionEvent = (window as unknown as { DeviceMotionEvent?: unknown })
    .DeviceMotionEvent;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-02T12:00:00Z'));
    Object.defineProperty(window, 'DeviceMotionEvent', {
      configurable: true,
      writable: true,
      value: class FakeDeviceMotionEvent extends Event {},
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalDeviceMotionEvent === undefined) {
      delete (window as unknown as { DeviceMotionEvent?: unknown }).DeviceMotionEvent;
    } else {
      Object.defineProperty(window, 'DeviceMotionEvent', {
        configurable: true,
        writable: true,
        value: originalDeviceMotionEvent,
      });
    }
  });

  it('triggers onShake after two linear acceleration peaks and enforces cooldown', () => {
    const onShake = vi.fn();
    renderHook(() => useShakeToUndo({ enabled: true, onShake }));

    // Single jolt does not trigger
    dispatchMotion({ acceleration: { x: 20, y: 0, z: 0 } });
    expect(onShake).not.toHaveBeenCalled();

    // Too-close sample (< 80ms) is ignored
    vi.advanceTimersByTime(40);
    dispatchMotion({ acceleration: { x: -20, y: 0, z: 0 } });
    expect(onShake).not.toHaveBeenCalled();

    // Second peak after 120ms triggers shake
    vi.advanceTimersByTime(120);
    dispatchMotion({ acceleration: { x: -20, y: 0, z: 0 } });
    expect(onShake).toHaveBeenCalledTimes(1);

    // Cooldown suppresses immediate re-trigger
    vi.advanceTimersByTime(300);
    dispatchMotion({ acceleration: { x: 20, y: 0, z: 0 } });
    vi.advanceTimersByTime(120);
    dispatchMotion({ acceleration: { x: -20, y: 0, z: 0 } });
    expect(onShake).toHaveBeenCalledTimes(1);

    // After cooldown (> 1200ms), another shake triggers
    vi.advanceTimersByTime(1000);
    dispatchMotion({ acceleration: { x: 20, y: 0, z: 0 } });
    vi.advanceTimersByTime(120);
    dispatchMotion({ acceleration: { x: -20, y: 0, z: 0 } });
    expect(onShake).toHaveBeenCalledTimes(2);
  });

  it('falls back to accelerationIncludingGravity delta when linear acceleration is unavailable', () => {
    const onShake = vi.fn();
    renderHook(() => useShakeToUndo({ enabled: true, onShake }));

    // Baseline resting gravity
    dispatchMotion({ accelerationIncludingGravity: { x: 0, y: 0, z: 9.8 } });
    vi.advanceTimersByTime(120);
    dispatchMotion({ accelerationIncludingGravity: { x: 22, y: 0, z: 9.8 } });
    expect(onShake).not.toHaveBeenCalled();

    vi.advanceTimersByTime(120);
    dispatchMotion({ accelerationIncludingGravity: { x: -18, y: 0, z: 9.8 } });
    expect(onShake).toHaveBeenCalledTimes(1);
  });

  it('does not listen when disabled', () => {
    const onShake = vi.fn();
    renderHook(() => useShakeToUndo({ enabled: false, onShake }));

    dispatchMotion({ acceleration: { x: 25, y: 0, z: 0 } });
    vi.advanceTimersByTime(120);
    dispatchMotion({ acceleration: { x: -25, y: 0, z: 0 } });
    expect(onShake).not.toHaveBeenCalled();
  });

  it('detects support and requests iOS motion permission when required', async () => {
    expect(isShakeSupported()).toBe(true);
    expect(needsMotionPermission()).toBe(false);
    expect(await requestMotionPermission()).toBe('granted');

    const requestPermission = vi.fn(async () => 'granted' as const);
    Object.defineProperty(window, 'DeviceMotionEvent', {
      configurable: true,
      writable: true,
      value: Object.assign(class FakeIOSDeviceMotionEvent extends Event {}, {
        requestPermission,
      }),
    });

    expect(needsMotionPermission()).toBe(true);
    expect(await requestMotionPermission()).toBe('granted');
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });
});
