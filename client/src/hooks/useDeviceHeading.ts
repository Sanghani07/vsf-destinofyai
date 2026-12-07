import { useState, useEffect, useRef, useCallback } from 'react';
import { tiltCompensatedHeading } from '@/lib/tracking/compass';

// Circular low-pass filter — correctly handles the 0 / 360 wraparound so
// a heading oscillating between 358° and 2° doesn't average to 180°.
function circularSmooth(prev: number, next: number, alpha: number): number {
  const p = (prev * Math.PI) / 180;
  const n = (next * Math.PI) / 180;
  const sx = Math.cos(p) * (1 - alpha) + Math.cos(n) * alpha;
  const sy = Math.sin(p) * (1 - alpha) + Math.sin(n) * alpha;
  return ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360;
}

export interface DeviceHeadingResult {
  /** Smoothed compass heading in degrees (0 = North, 90 = East). null until first reading. */
  heading: number | null;
  /** iOS only: ± degrees of compass error (-1 = uncalibrated). null when the browser doesn't say. */
  accuracyDeg: number | null;
  permissionState: 'unknown' | 'granted' | 'denied' | 'unavailable';
  /** Call from a user-gesture handler (button click) to request iOS permission.
   *  Returns true if the listener was successfully started. */
  requestPermission: () => Promise<boolean>;
}

/** Called for EVERY compass reading (unsmoothed), with its time and whether its accuracy is acceptable. */
export type CompassSampleListener = (heading: number, tMs: number, trusted: boolean) => void;

/** iOS reports ± degrees; -1 means uncalibrated. Android doesn't report it. */
const MAX_TRUSTED_ACCURACY_DEG = 35;

function screenAngle(): number {
  if (typeof window === 'undefined') return 0;
  const a = window.screen?.orientation?.angle;
  if (typeof a === 'number') return a;
  const legacy = (window as Window & { orientation?: number }).orientation;
  return typeof legacy === 'number' ? (legacy + 360) % 360 : 0;
}

export function useDeviceHeading(onSample?: CompassSampleListener): DeviceHeadingResult {
  const onSampleRef = useRef(onSample);
  onSampleRef.current = onSample;
  const [heading, setHeading]               = useState<number | null>(null);
  const [accuracyDeg, setAccuracyDeg]       = useState<number | null>(null);
  const [permissionState, setPermissionState] =
    useState<DeviceHeadingResult['permissionState']>('unknown');
  const smoothedRef   = useRef<number | null>(null);
  const listeningRef  = useRef(false);
  // Android Chrome fires a *relative* 'deviceorientation' (alpha is relative
  // to where the phone pointed at page load) and an *absolute* one. Once an
  // absolute reading has been seen, relative readings are ignored.
  const absoluteSeenRef = useRef(false);

  const onOrientation = useCallback((e: DeviceOrientationEvent) => {
    let raw: number | null = null;

    // iOS exposes webkitCompassHeading directly (degrees clockwise from magnetic North).
    const webkit = (e as DeviceOrientationEvent & { webkitCompassHeading?: number })
      .webkitCompassHeading;
    if (e.absolute) absoluteSeenRef.current = true;
    else if (absoluteSeenRef.current && webkit == null) return;

    const webkitAcc = (e as DeviceOrientationEvent & { webkitCompassAccuracy?: number })
      .webkitCompassAccuracy;
    if (webkitAcc != null) setAccuracyDeg(webkitAcc);

    if (webkit != null && webkit >= 0) {
      // iOS: already tilt-compensated by the OS.
      raw = webkit;
    } else if (e.alpha != null) {
      // Android: works at any tilt (upright in the hand, not only flat) —
      // plain `360 − alpha` barely changed when an upright phone turned.
      raw = tiltCompensatedHeading(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    }

    if (raw == null) return;

    const trusted =
      webkitAcc == null || (webkitAcc >= 0 && webkitAcc <= MAX_TRUSTED_ACCURACY_DEG);
    onSampleRef.current?.(raw, performance.now(), trusted);

    if (smoothedRef.current == null) {
      smoothedRef.current = raw;
      setHeading(raw);
      return;
    }

    smoothedRef.current = circularSmooth(smoothedRef.current, raw, 0.2);
    setHeading(smoothedRef.current);
  }, []);

  const startListening = useCallback(() => {
    if (listeningRef.current) return;
    window.addEventListener('deviceorientationabsolute', onOrientation as EventListener, true);
    window.addEventListener('deviceorientation', onOrientation, true);
    listeningRef.current = true;
  }, [onOrientation]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setPermissionState('unavailable');
      return false;
    }

    if (listeningRef.current) return true; // already listening

    // iOS 13+ requires an explicit permission request from a user gesture.
    const DOE = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof DOE.requestPermission === 'function') {
      try {
        const result = await DOE.requestPermission();
        if (result === 'granted') {
          setPermissionState('granted');
          startListening();
          return true;
        }
        setPermissionState('denied');
        return false;
      } catch {
        setPermissionState('denied');
        return false;
      }
    }

    // Android / desktop — no permission dialog needed.
    setPermissionState('granted');
    startListening();
    return true;
  }, [startListening]);

  useEffect(() => {
    return () => {
      if (listeningRef.current) {
        window.removeEventListener('deviceorientationabsolute', onOrientation as EventListener, true);
        window.removeEventListener('deviceorientation', onOrientation, true);
        listeningRef.current = false;
      }
    };
  }, [onOrientation]);

  return { heading, accuracyDeg, permissionState, requestPermission };
}
