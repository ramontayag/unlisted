import { useEffect, useRef } from 'react';

export type MotionPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

interface DeviceMotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const LINEAR_ACCEL_THRESHOLD = 15; // m/s^2 (acceleration without gravity)
const GRAVITY_DELTA_THRESHOLD = 18; // m/s^2 (delta on accelerationIncludingGravity)
const REQUIRED_PEAKS = 2;
const PEAK_WINDOW_MS = 650;
const MIN_PEAK_GAP_MS = 80;
const COOLDOWN_MS = 1200;

export function isShakeSupported(): boolean {
  return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
}

export function needsMotionPermission(): boolean {
  if (typeof window === 'undefined') return false;
  const ctor = (
    window as unknown as { DeviceMotionEvent?: DeviceMotionEventWithPermission }
  ).DeviceMotionEvent;
  return typeof ctor?.requestPermission === 'function';
}

export async function requestMotionPermission(): Promise<MotionPermissionState> {
  if (!isShakeSupported()) return 'unsupported';
  const ctor = (
    window as unknown as { DeviceMotionEvent?: DeviceMotionEventWithPermission }
  ).DeviceMotionEvent;
  if (typeof ctor?.requestPermission !== 'function') {
    return 'granted';
  }
  try {
    const result = await ctor.requestPermission();
    return result === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

export interface UseShakeToUndoOptions {
  enabled: boolean;
  onShake: () => void;
}

function isFiniteSample(
  accel: DeviceMotionEventAcceleration | null | undefined,
): accel is { x: number | null; y: number | null; z: number | null } {
  if (!accel) return false;
  return (
    typeof accel.x === 'number' ||
    typeof accel.y === 'number' ||
    typeof accel.z === 'number'
  );
}

export function useShakeToUndo({ enabled, onShake }: UseShakeToUndoOptions): void {
  const onShakeRef = useRef(onShake);
  onShakeRef.current = onShake;

  useEffect(() => {
    if (!enabled || !isShakeSupported()) return;

    let lastGravitySample: { x: number; y: number; z: number } | null = null;
    let peakTimestamps: number[] = [];
    let lastTriggerAt = -Infinity;

    const handleMotion = (event: DeviceMotionEvent) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        lastGravitySample = null;
        peakTimestamps = [];
        return;
      }

      const now = Date.now();
      if (now - lastTriggerAt < COOLDOWN_MS) return;

      let exceeded = false;

      if (isFiniteSample(event.acceleration)) {
        const x = event.acceleration.x ?? 0;
        const y = event.acceleration.y ?? 0;
        const z = event.acceleration.z ?? 0;
        if (Math.hypot(x, y, z) >= LINEAR_ACCEL_THRESHOLD) {
          exceeded = true;
        }
      } else if (isFiniteSample(event.accelerationIncludingGravity)) {
        const x = event.accelerationIncludingGravity.x ?? 0;
        const y = event.accelerationIncludingGravity.y ?? 0;
        const z = event.accelerationIncludingGravity.z ?? 0;
        if (lastGravitySample) {
          const delta = Math.hypot(
            x - lastGravitySample.x,
            y - lastGravitySample.y,
            z - lastGravitySample.z,
          );
          if (delta >= GRAVITY_DELTA_THRESHOLD) {
            exceeded = true;
          }
        }
        lastGravitySample = { x, y, z };
      }

      if (!exceeded) return;

      const lastPeak = peakTimestamps[peakTimestamps.length - 1];
      if (lastPeak !== undefined && now - lastPeak < MIN_PEAK_GAP_MS) {
        return;
      }

      peakTimestamps = peakTimestamps.filter((t) => now - t <= PEAK_WINDOW_MS);
      peakTimestamps.push(now);

      if (peakTimestamps.length >= REQUIRED_PEAKS) {
        peakTimestamps = [];
        lastTriggerAt = now;
        onShakeRef.current();
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => {
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [enabled]);
}
