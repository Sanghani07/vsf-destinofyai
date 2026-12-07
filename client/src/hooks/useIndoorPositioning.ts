import { useCallback, useEffect, useRef, useState } from 'react';
import { useDeviceHeading } from './useDeviceHeading';
import { StepDetector } from '@/lib/tracking/stepDetector';
import { RouteTrack, type TrackPoint } from '@/lib/tracking/routeTrack';
import {
  HeadingWindow,
  MIN_CORNER_DEG,
  SIDEWAYS_STEPS,
  WRONG_WAY_STEPS,
  classify,
  judgeStep,
  type DirectionVerdict,
  type TurnSide,
} from '@/lib/tracking/direction';
import { HeadingFusion } from '@/lib/tracking/headingFusion';
import { GyroHeading } from '@/lib/tracking/gyroHeading';
import { verticalTurnRate } from '@/lib/tracking/compass';
import { normDeg, toFraction, toMetres, type FloorScale } from '@/lib/tracking/geometry';

// Live indoor tracking for the patient web app.
//
// Browsers cannot read Wi-Fi or BLE signal strength, so absolute position
// comes only from anchors (the QR the patient scanned, or a room they pick).
// Between anchors the position moves ONLY on real walking steps.
//
// This is pedestrian dead reckoning (PDR):
//   - accelerometer → steps, and each step's length from how hard it bounced
//     (StepDetector, Weinberg model),
//   - gyroscope + compass → walking direction (HeadingFusion): the gyro sees a
//     turn instantly and isn't fooled by steel indoors; the compass keeps it
//     pointing at true north,
//   - the route → map matching: the dot stays on the corridor.
// When the compass can't be used (disturbed indoors, or the plan has no "map
// north") the gyroscope carries the direction on its own (GyroHeading): it is
// aligned to the corridor when the walk starts and pulled back onto it on
// every confirmed step, so it can't drift, and it still sees every real turn.
// A step with no direction at all never moves the dot along the route "on
// faith" — that is what made it keep going straight after the patient turned.
//
// Outdoors (e.g. a festival campus whose plan is placed on the map) GPS is
// fused in (gpsFix): steps give smooth, instant movement but drift; GPS is
// noisy but never drifts. Each fix pulls the dot towards it by a Kalman
// weight — the PDR uncertainty (grows ~5% of distance walked) against the
// GPS accuracy — so a precise fix corrects a long walk, a vague fix barely
// nudges a fresh anchor. On a route the fix corrects the progress along it;
// fixes clearly away from the route take the dot off it (re-route offered),
// and a fix back on the route snaps it back on.
//
// While walking the right way the dot is snapped to the route. At corners it
// waits for the patient to actually turn; turning early (near the corner) is
// accepted, walking straight past it or turning the other way is flagged.
// When the patient goes the wrong way the dot stops being snapped and follows
// their real steps ("free" mode) until they come back onto the route.
//
// Compass → plan alignment comes from the floor plan's planUpHeadingDeg (set
// by the admin) or a one-tap calibration by the patient.
//
// Positions are fractions of the plan image (x right, y down) — the same
// convention as QR codes, route waypoints and SchematicMap.

export interface LivePosition {
  x: number;
  y: number;
  floorId: string;
}

export type TrackingStatus =
  | 'NO_ANCHOR' // no QR scanned / room picked yet — we don't know where you are
  | 'READY' // position known, sensors not started
  | 'STARTING' // asking for sensor permission / waiting for first motion sample
  | 'TRACKING' // counting real steps
  | 'SENSORS_UNAVAILABLE' // device has no motion sensors (e.g. desktop)
  | 'PERMISSION_DENIED';

export interface RouteProgress {
  /** Index into the route waypoints of the last one reached. */
  passedIndex: number;
  progressM: number;
  totalM: number;
  /** Set when the patient reached a lift/stairs and must confirm the next floor. */
  awaitingFloorId: string | null;
  arrived: boolean;
  /** Off the route long enough to offer a re-route. */
  offRoute: boolean;
}

export { type DirectionVerdict, type TurnSide };

/** Where the walking direction of the last step came from. */
export type HeadingSource = 'compass' | 'gyro' | 'debug' | 'none';

export const STRIDE_M = 0.7;
const NO_MOTION_TIMEOUT_MS = 3000;
const WALKING_HOLD_MS = 1500;
/** Back on the route: within this distance, heading the route's way, for REJOIN_STEPS steps. */
const REJOIN_DISTANCE_M = 3;
const REJOIN_STEPS = 2;
const REROUTE_AFTER_FREE_STEPS = 8;
/** How far the patient may walk straight past a corner before "missed the turn" (step-length error). */
const MIN_OVERSHOOT_M = 3;
const MAX_OVERSHOOT_M = 8;
const HEADING_UI_MS = 100;
/** PDR error per metre walked (Weinberg step length ≈ 5%). */
const PDR_DRIFT_PER_M = 0.05;
/** Ignore GPS fixes vaguer than this (indoors / bad sky view). */
const GPS_MAX_ACCURACY_M = 35;
/** A fix this close to the route (or 1.5× its accuracy) counts as "on the route". */
const GPS_ON_ROUTE_M = 20;
/** Consecutive far-away fixes before GPS takes the dot off the route. */
const GPS_OFF_ROUTE_FIXES = 3;
/** GPS counts as live while a fix arrived this recently. */
const GPS_FRESH_MS = 15000;
/** How fast the true position may wander between fixes (m/s): small while steps are counted, walking-to-jogging pace without them. */
const MOVE_NOISE_WITH_STEPS = 0.4;
const MOVE_NOISE_NO_STEPS = 2;
/** Consecutive fixes far outside the expected error before GPS is trusted outright (one stray jump is ignored). */
const GPS_JUMP_FIXES = 2;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Allowed error at a corner grows with the corridor length (≈6% step-length error). */
const cornerToleranceM = (segmentLengthM: number) =>
  Math.min(MAX_OVERSHOOT_M, Math.max(MIN_OVERSHOOT_M, segmentLengthM * 0.06));

type MotionPermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * iPhone / iPad (any browser there runs WebKit). iOS reports gravity inverted,
 * which flips the gyro's turn sign. Not detected from requestPermission:
 * current Chrome (Android included) has it too, which flipped every turn on
 * Android whenever the compass couldn't correct it.
 */
export const isIOS = (ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0) =>
  /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1); // iPadOS reports "Macintosh"

export function useIndoorPositioning(
  scaleFor: (floorId: string) => FloorScale,
  planUpFor: (floorId: string) => number | null = () => null,
) {
  // Always read the latest props without re-creating callbacks.
  const scaleRef = useRef(scaleFor);
  scaleRef.current = scaleFor;
  const sf = useCallback((floorId: string) => scaleRef.current(floorId), []);
  const planUpRef = useRef(planUpFor);
  planUpRef.current = planUpFor;

  const [position, setPosition] = useState<LivePosition | null>(null);
  const [anchorLabel, setAnchorLabel] = useState<string | null>(null);
  const [status, setStatus] = useState<TrackingStatus>('NO_ANCHOR');
  const [stepCount, setStepCount] = useState(0);
  const [metresSinceAnchor, setMetresSinceAnchor] = useState(0);
  const [routeProgress, setRouteProgress] = useState<RouteProgress | null>(null);
  const [direction, setDirection] = useState<DirectionVerdict>('UNKNOWN');
  const [turnHint, setTurnHint] = useState<TurnSide | null>(null);
  const [followingRoute, setFollowingRoute] = useState(true);
  const [isWalking, setIsWalking] = useState(false);
  const [patientOffset, setPatientOffset] = useState<number | null>(null);
  const [lastStepBearing, setLastStepBearing] = useState<number | null>(null);
  const [compassReliable, setCompassReliable] = useState(true);
  const [fusedHeading, setFusedHeading] = useState<number | null>(null);
  const [headingSource, setHeadingSource] = useState<HeadingSource>('none');
  const [stepLengthM, setStepLengthM] = useState(STRIDE_M);
  // PDR + GPS fused position uncertainty (1σ, metres).
  const uncRef = useRef(1);
  const [uncertaintyM, setUncertaintyM] = useState(1);
  const setUnc = useCallback((v: number) => {
    uncRef.current = v;
    setUncertaintyM(v);
  }, []);
  const [gps, setGps] = useState<{ at: number; accuracyM: number } | null>(null);
  const gpsFarRef = useRef(0);
  const gpsLastRef = useRef(0);
  const gpsJumpRef = useRef(0);
  // Gyro-only direction on the plan, aligned to / corrected by the route.
  const gyroRef = useRef(new GyroHeading());

  // Compass + gyro → one walking direction. Every compass sample goes straight in.
  const fusionRef = useRef<HeadingFusion | null>(null);
  if (!fusionRef.current) fusionRef.current = new HeadingFusion({ initialSign: isIOS() ? 1 : -1 });
  const { heading, requestPermission: requestHeading } = useDeviceHeading((h, t, trusted) =>
    fusionRef.current!.onCompass(h, t, trusted),
  );
  const headingRef = useRef<number | null>(null);
  headingRef.current = heading;

  const posRef = useRef<LivePosition | null>(null);
  const trackRef = useRef<RouteTrack | null>(null);
  const stretchRef = useRef(0);
  const progressRef = useRef(0);
  const awaitingRef = useRef<string | null>(null);
  const arrivedRef = useRef(false);
  const followingRef = useRef(true);
  const badStepsRef = useRef(0);
  const freeStepsRef = useRef(0);
  const overshootRef = useRef(0);
  const leftAtRef = useRef(0);
  const rejoinStreakRef = useRef(0);
  /** Why the dot left the route — a specific turn warning is kept, not replaced by a generic one. */
  const leftBecauseRef = useRef<DirectionVerdict>('UNKNOWN');
  const patientOffsetRef = useRef<number | null>(null);
  const windowRef = useRef(new HeadingWindow(3));
  const detectorRef = useRef(new StepDetector());
  const motionListenerRef = useRef<((e: DeviceMotionEvent) => void) | null>(null);
  const noMotionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const walkingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** Compass → plan offset for a floor: add to a compass heading to get a plan bearing. */
  const offsetFor = useCallback((floorId: string): number | null => {
    const planUp = planUpRef.current(floorId);
    if (planUp != null) return normDeg(-planUp);
    return patientOffsetRef.current;
  }, []);

  const movePosition = useCallback((p: LivePosition) => {
    posRef.current = p;
    setPosition(p);
  }, []);

  const setFollowing = useCallback((v: boolean) => {
    followingRef.current = v;
    setFollowingRoute(v);
  }, []);

  const publishRoute = useCallback(() => {
    const track = trackRef.current;
    if (!track) {
      setRouteProgress(null);
      return;
    }
    const k = stretchRef.current;
    setRouteProgress({
      passedIndex: track.passedIndex(k, progressRef.current),
      progressM: progressRef.current,
      totalM: track.totalM,
      awaitingFloorId: awaitingRef.current,
      arrived: arrivedRef.current,
      offRoute: !followingRef.current && freeStepsRef.current >= REROUTE_AFTER_FREE_STEPS,
    });
  }, []);

  const resetDirection = useCallback(() => {
    badStepsRef.current = 0;
    freeStepsRef.current = 0;
    overshootRef.current = 0;
    rejoinStreakRef.current = 0;
    windowRef.current.clear();
    // New route / anchor / floor: the gyro re-aligns on the first step.
    gyroRef.current.reset();
    setFollowing(true);
    setDirection('UNKNOWN');
    setTurnHint(null);
  }, [setFollowing]);

  /** Moves `pos` one stride along a plan bearing (free walking). */
  const stepFrom = useCallback(
    (pos: LivePosition, bearing: number, stride: number): LivePosition => {
      const sc = sf(pos.floorId);
      const b = (bearing * Math.PI) / 180;
      const [xm, ym] = toMetres(pos.x, pos.y, sc);
      const [nx, ny] = toFraction(xm + stride * Math.sin(b), ym - stride * Math.cos(b), sc);
      return { x: clamp01(nx), y: clamp01(ny), floorId: pos.floorId };
    },
    [sf],
  );

  const leaveRoute = useCallback(
    (verdict: DirectionVerdict, pos: LivePosition, stepBearing: number, stride: number, steps: number) => {
      setDirection(verdict);
      setFollowing(false);
      leftBecauseRef.current = verdict;
      leftAtRef.current = progressRef.current;
      rejoinStreakRef.current = 0;
      // Count from the first wrong step, so re-route is offered after ~8 steps total.
      freeStepsRef.current = steps;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try { navigator.vibrate([200, 100, 200]); } catch { /* not allowed */ }
      }
      movePosition(stepFrom(pos, stepBearing, stride * steps));
    },
    [movePosition, setFollowing, stepFrom],
  );

  /** Advances the live position by one walking step. */
  const applyStep = useCallback(
    (stride = STRIDE_M, forcedBearing?: number) => {
      const pos = posRef.current;
      if (!pos) return;
      setStepCount((c) => c + 1);
      setMetresSinceAnchor((m) => m + stride);
      setStepLengthM(stride);
      setUnc(uncRef.current + stride * PDR_DRIFT_PER_M);
      setIsWalking(true);
      if (walkingTimerRef.current) clearTimeout(walkingTimerRef.current);
      walkingTimerRef.current = setTimeout(() => setIsWalking(false), WALKING_HOLD_MS);

      // Plan-space bearing of THIS step. Only a fresh reading counts —
      // never the last known one (that kept the dot going straight after a turn).
      const now = performance.now();
      const track = trackRef.current;
      let raw: number | null = null;
      if (forcedBearing != null) {
        raw = forcedBearing;
      } else {
        const fh = fusionRef.current!.heading(now);
        const off = offsetFor(pos.floorId);
        if (fh != null && off != null) raw = normDeg(fh + off);
      }
      if (raw != null) windowRef.current.push(raw);
      else windowRef.current.clear();
      const compassOk = raw != null && windowRef.current.reliable();
      setCompassReliable(compassOk);

      let stepBearing: number | null = null;
      let source: HeadingSource = 'none';
      const gyro = gyroRef.current;
      if (compassOk) {
        stepBearing = windowRef.current.mean();
        source = forcedBearing != null ? 'debug' : 'compass';
        // Keep the gyro in step with a good compass: a later handover won't jump.
        if (forcedBearing == null && stepBearing != null) gyro.nudge(stepBearing, 0.5);
      } else if (forcedBearing == null) {
        // No usable compass: the gyroscope, aligned to the corridor the
        // patient sets off along, carries the direction.
        if (!gyro.aligned && track && followingRef.current && !arrivedRef.current && !awaitingRef.current) {
          const start = track.segmentAt(stretchRef.current, progressRef.current, sf, MIN_CORNER_DEG).bearing;
          if (start != null) gyro.align(start);
        }
        stepBearing = gyro.heading(now);
        if (stepBearing != null) source = 'gyro';
      }
      setHeadingSource(source);
      setLastStepBearing(stepBearing);

      if (track && !arrivedRef.current && !awaitingRef.current) {
        const k = stretchRef.current;

        if (followingRef.current) {
          const p = progressRef.current;
          const seg = track.segmentAt(k, p, sf, MIN_CORNER_DEG);
          const j = judgeStep(stepBearing, {
            bearing: seg.bearing,
            prevBearing: seg.prevBearing,
            nextBearing: seg.nextBearing,
            fromStartM: p - seg.startM,
            toEndM: seg.endM - p,
            approachZoneM: cornerToleranceM(seg.endM - seg.startM),
          });

          if (j.verdict === 'OK') {
            badStepsRef.current = 0;
            overshootRef.current = 0;
            setDirection('OK');
            setTurnHint(null);
            const s = track.stretches[k]!;
            // Turned early for the next corner: jump to the corner, carry on round it.
            const from = j.takeTurn ? seg.endM : p;
            let next = from + stride;
            // A straight step never carries the dot round a corner — it waits
            // at the corner until the patient actually turns.
            if (!j.takeTurn && seg.nextBearing != null) next = Math.min(next, seg.endM);
            progressRef.current = track.clampToStretch(k, next);
            if (progressRef.current >= s.endM - 0.01) {
              if (k < track.stretches.length - 1) awaitingRef.current = track.stretches[k + 1]!.floorId;
              else arrivedRef.current = true;
            }
            movePosition(track.pointAt(k, progressRef.current));
            // Map matching corrects the gyro: a confirmed step along a corridor
            // means the patient faces the corridor they just walked — the new
            // one after taking a corner. (Never the corridor beyond a corner
            // they're only standing at: that would invent a turn.)
            if (source === 'gyro') {
              const along = j.takeTurn ? seg.nextBearing : seg.bearing;
              if (along != null) gyro.nudge(along, j.takeTurn ? 0.6 : 0.2);
            }
          } else if (j.verdict === 'UNKNOWN') {
            // No fresh direction: hold the position rather than guess.
            badStepsRef.current = 0;
            setDirection('UNKNOWN');
          } else if (j.verdict === 'MISSED_TURN') {
            // Still walking the old direction at a corner. Step-length error means
            // the real corner may be a few metres further: allow that, then warn.
            overshootRef.current += stride;
            const prevLen = seg.startM - (seg.prevStartM ?? seg.startM);
            const allowed = cornerToleranceM(prevLen);
            if (overshootRef.current > allowed && stepBearing != null) {
              setTurnHint(j.turn);
              leaveRoute('MISSED_TURN', pos, stepBearing, stride, Math.max(1, Math.round(overshootRef.current / stride)));
              overshootRef.current = 0;
            }
          } else {
            // Wrong way / sideways / wrong turn: don't advance; after two steps, follow the real walk.
            badStepsRef.current += 1;
            const needed = j.verdict === 'WRONG_WAY' ? WRONG_WAY_STEPS : SIDEWAYS_STEPS;
            if (badStepsRef.current >= needed && stepBearing != null) {
              setTurnHint(j.turn);
              leaveRoute(j.verdict, pos, stepBearing, stride, badStepsRef.current);
            }
          }
        } else {
          // Free mode: follow the real walk (only possible with a direction).
          freeStepsRef.current += 1;
          const next = stepBearing != null ? stepFrom(pos, stepBearing, stride) : pos;
          movePosition(next);

          // Rejoin only near where they left the route (not any part of it that
          // happens to be close), heading the route's way, for 2 steps in a row.
          const hit = track.project(next.floorId, next.x, next.y, sf);
          let rejoined = false;
          if (
            hit && stepBearing != null && hit.stretch === k &&
            hit.distanceM <= REJOIN_DISTANCE_M &&
            hit.progressM >= leftAtRef.current - 5 && hit.progressM <= leftAtRef.current + 20
          ) {
            const seg = track.segmentAt(k, hit.progressM, sf, MIN_CORNER_DEG);
            const onIt =
              (seg.bearing != null && classify(stepBearing, seg.bearing) === 'OK') ||
              (seg.nextBearing != null && seg.endM - hit.progressM <= 3 && classify(stepBearing, seg.nextBearing) === 'OK');
            rejoinStreakRef.current = onIt ? rejoinStreakRef.current + 1 : 0;
            if (rejoinStreakRef.current >= REJOIN_STEPS) {
              stretchRef.current = hit.stretch;
              progressRef.current = hit.progressM;
              badStepsRef.current = 0;
              freeStepsRef.current = 0;
              overshootRef.current = 0;
              rejoinStreakRef.current = 0;
              setFollowing(true);
              setDirection('OK');
              setTurnHint(null);
              movePosition(track.pointAt(hit.stretch, hit.progressM));
              rejoined = true;
            }
          } else {
            rejoinStreakRef.current = 0;
          }
          if (!rejoined && hit && stepBearing != null) {
            const rb = track.segmentAt(hit.stretch, hit.progressM, sf, MIN_CORNER_DEG).bearing;
            // Drifting sideways turned into heading straight back = wrong way.
            // A missed/wrong-turn warning is kept: "turn right here" is more useful.
            if (rb != null && leftBecauseRef.current === 'SIDEWAYS' && classify(stepBearing, rb) === 'WRONG_WAY') {
              setDirection('WRONG_WAY');
            }
          }
        }
        publishRoute();
        return;
      }

      // No route (or waiting at a lift): free walking when the direction is known.
      if (!track && stepBearing != null) movePosition(stepFrom(pos, stepBearing, stride));
    },
    [leaveRoute, movePosition, offsetFor, publishRoute, setFollowing, setUnc, sf, stepFrom],
  );

  /**
   * A GPS fix (plan fractions + its accuracy in metres), fused with the
   * step-based position. See the header comment.
   */
  const gpsFix = useCallback(
    (g: LivePosition, accuracyM: number) => {
      const pos = posRef.current;
      if (!pos || pos.floorId !== g.floorId || !(accuracyM > 0) || accuracyM > GPS_MAX_ACCURACY_M) return;
      const now = Date.now();
      setGps({ at: now, accuracyM });

      // Predict: since the last fix the person may have moved (fast when
      // no steps are being counted), so the position's error grows with time.
      const dt = gpsLastRef.current ? Math.min(10, (now - gpsLastRef.current) / 1000) : 0;
      gpsLastRef.current = now;
      const q = motionListenerRef.current ? MOVE_NOISE_WITH_STEPS : MOVE_NOISE_NO_STEPS;
      const varP = uncRef.current ** 2 + (q * dt) ** 2;
      const varG = accuracyM ** 2;

      const sc = sf(pos.floorId);
      const [px, py] = toMetres(pos.x, pos.y, sc);
      const [gx, gy] = toMetres(g.x, g.y, sc);
      // Update: Kalman weight of the fix. Far outside the expected error on
      // two fixes in a row → the dot was wrong, trust GPS (one stray fix isn't).
      let w = varP / (varP + varG);
      if (Math.hypot(gx - px, gy - py) > 3 * Math.sqrt(varP + varG)) {
        gpsJumpRef.current += 1;
        if (gpsJumpRef.current >= GPS_JUMP_FIXES) w = 0.85;
      } else {
        gpsJumpRef.current = 0;
      }
      setUnc(Math.max(1, Math.sqrt((1 - w) ** 2 * varP + w ** 2 * varG)));
      const [bx, by] = toFraction(px + w * (gx - px), py + w * (gy - py), sc);
      const blended: LivePosition = { x: clamp01(bx), y: clamp01(by), floorId: pos.floorId };

      const track = trackRef.current;
      if (!track || awaitingRef.current) {
        if (!track) movePosition(blended);
        return;
      }
      const k = stretchRef.current;
      const hit = track.project(g.floorId, g.x, g.y, sf);
      const onRoute = Boolean(hit && hit.stretch === k && hit.distanceM <= Math.max(GPS_ON_ROUTE_M, accuracyM * 1.5));

      if (followingRef.current) {
        if (arrivedRef.current) return;
        if (onRoute && hit) {
          gpsFarRef.current = 0;
          const s = track.stretches[k]!;
          // GPS puts them within a few metres of the end of this stretch: they're there.
          const atEnd = hit.progressM >= s.endM - Math.min(8, accuracyM);
          progressRef.current = atEnd
            ? s.endM
            : track.clampToStretch(k, progressRef.current + w * (hit.progressM - progressRef.current));
          if (progressRef.current >= s.endM - 0.5) {
            if (k < track.stretches.length - 1) awaitingRef.current = track.stretches[k + 1]!.floorId;
            else arrivedRef.current = true;
          }
          movePosition(track.pointAt(k, progressRef.current));
          publishRoute();
          return;
        }
        gpsFarRef.current += 1;
        if (gpsFarRef.current >= GPS_OFF_ROUTE_FIXES) {
          // Clearly somewhere else: show where they really are, offer a re-route.
          gpsFarRef.current = 0;
          leftBecauseRef.current = 'SIDEWAYS';
          leftAtRef.current = progressRef.current;
          rejoinStreakRef.current = 0;
          freeStepsRef.current = REROUTE_AFTER_FREE_STEPS;
          setDirection('SIDEWAYS');
          setFollowing(false);
          movePosition(blended);
          publishRoute();
        }
        return;
      }

      // Off the route: follow GPS + steps; a good fix back on the route rejoins it.
      movePosition(blended);
      if (onRoute && hit && accuracyM <= GPS_ON_ROUTE_M && hit.distanceM <= Math.max(6, accuracyM) && hit.progressM >= leftAtRef.current - 10) {
        stretchRef.current = hit.stretch;
        progressRef.current = hit.progressM;
        badStepsRef.current = 0;
        freeStepsRef.current = 0;
        overshootRef.current = 0;
        rejoinStreakRef.current = 0;
        gpsFarRef.current = 0;
        setFollowing(true);
        setDirection('OK');
        setTurnHint(null);
        movePosition(track.pointAt(hit.stretch, hit.progressM));
      }
      publishRoute();
    },
    [movePosition, publishRoute, setFollowing, setUnc, sf],
  );

  /** Sets the true position from a QR scan or a room the patient picked. */
  const anchor = useCallback(
    (p: LivePosition, label?: string) => {
      setAnchorLabel(label ?? null);
      setMetresSinceAnchor(0);
      setUnc(1);
      gpsFarRef.current = 0;
      gpsJumpRef.current = 0;
      setStatus((s) => (s === 'NO_ANCHOR' ? 'READY' : s));
      resetDirection();

      const track = trackRef.current;
      if (track) {
        const hit = track.project(p.floorId, p.x, p.y, sf);
        if (hit && hit.distanceM <= 10) {
          stretchRef.current = hit.stretch;
          progressRef.current = hit.progressM;
          awaitingRef.current = null;
          arrivedRef.current = false;
          movePosition(track.pointAt(hit.stretch, hit.progressM));
          publishRoute();
          return;
        }
        // A real anchor away from the route: show where they really are.
        leftAtRef.current = progressRef.current;
        setFollowing(false);
      }
      movePosition(p);
      publishRoute();
    },
    [movePosition, publishRoute, resetDirection, setFollowing, setUnc, sf],
  );

  /**
   * Starts following a route. `points` are the route waypoints in order.
   * `resume` keeps the patient's progress (same route re-fed, e.g. after a
   * language switch or the floor scale finished loading).
   */
  const setRoute = useCallback(
    (points: TrackPoint[] | null, opts: { resume?: boolean } = {}) => {
      if (!points || points.length === 0) {
        trackRef.current = null;
        awaitingRef.current = null;
        arrivedRef.current = false;
        resetDirection();
        publishRoute();
        return;
      }
      const track = new RouteTrack(points, sf);
      trackRef.current = track;

      const pos = posRef.current;
      if (opts.resume && pos) {
        const hit = track.project(pos.floorId, pos.x, pos.y, sf);
        if (hit) {
          stretchRef.current = hit.stretch;
          progressRef.current = hit.progressM;
          publishRoute();
          return;
        }
      }

      awaitingRef.current = null;
      arrivedRef.current = false;
      stretchRef.current = 0;
      progressRef.current = 0;
      resetDirection();
      if (track.totalM === 0 && track.stretches.length === 1) arrivedRef.current = true;
      // The route starts where the patient is, so snap the position to its start.
      movePosition(track.pointAt(0, 0));
      publishRoute();
    },
    [movePosition, publishRoute, resetDirection, sf],
  );

  /** Patient confirms they reached the next floor via lift/stairs. */
  const confirmFloorChange = useCallback(() => {
    const track = trackRef.current;
    if (!track || !awaitingRef.current) return;
    const k = Math.min(stretchRef.current + 1, track.stretches.length - 1);
    stretchRef.current = k;
    progressRef.current = track.stretches[k]!.startM;
    awaitingRef.current = null;
    if (k === track.stretches.length - 1 && track.stretches[k]!.startM === track.totalM) {
      arrivedRef.current = true;
    }
    resetDirection();
    movePosition(track.pointAt(k, progressRef.current));
    publishRoute();
  }, [movePosition, publishRoute, resetDirection]);

  /** Direction the route goes from the current position (plan bearing). */
  const currentRouteBearing = (): number | null => {
    const track = trackRef.current;
    if (!track || !followingRef.current) return null;
    return track.segmentAt(stretchRef.current, progressRef.current, sf, MIN_CORNER_DEG).bearing;
  };

  /**
   * One-tap fallback when the floor plan has no "map north": the patient
   * points the phone along the route's first direction and taps OK.
   */
  const calibrateToRoute = useCallback(() => {
    const h = fusionRef.current!.heading(performance.now()) ?? headingRef.current;
    const track = trackRef.current;
    if (h == null || !track) return false;
    const rb = track.segmentAt(stretchRef.current, progressRef.current, sf, MIN_CORNER_DEG).bearing;
    if (rb == null) return false;
    patientOffsetRef.current = normDeg(rb - h);
    setPatientOffset(patientOffsetRef.current);
    windowRef.current.clear();
    return true;
  }, [sf]);

  const detachMotion = useCallback(() => {
    if (motionListenerRef.current) {
      window.removeEventListener('devicemotion', motionListenerRef.current, true);
      motionListenerRef.current = null;
    }
    if (noMotionTimerRef.current) {
      clearTimeout(noMotionTimerRef.current);
      noMotionTimerRef.current = null;
    }
    if (headingTimerRef.current) {
      clearInterval(headingTimerRef.current);
      headingTimerRef.current = null;
    }
  }, []);

  /** Must be called from a tap/click — mobile browsers only grant sensors after a user gesture. */
  const startTracking = useCallback(async () => {
    if (motionListenerRef.current) return;
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      setStatus('SENSORS_UNAVAILABLE');
      return;
    }
    setStatus('STARTING');

    const motionApi = DeviceMotionEvent as unknown as MotionPermissionApi;
    if (typeof motionApi.requestPermission === 'function') {
      try {
        if ((await motionApi.requestPermission()) !== 'granted') {
          setStatus('PERMISSION_DENIED');
          return;
        }
      } catch {
        setStatus('PERMISSION_DENIED');
        return;
      }
    }
    // Compass: needed for the wrong-direction check (tracking still works without it).
    void requestHeading();

    detectorRef.current.reset();
    let sawMotion = false;
    const onMotion = (e: DeviceMotionEvent) => {
      // StepDetector needs gravity included; every mainstream mobile browser provides it.
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      if (!sawMotion) {
        sawMotion = true;
        setStatus('TRACKING');
      }
      // Gyro: turning rate around the vertical feeds the direction instantly
      // (fused with the compass, and on its own for the route-aligned heading).
      if (e.rotationRate) {
        const rate = verticalTurnRate(e.rotationRate, { x: a.x, y: a.y, z: a.z });
        if (rate != null) {
          const now = performance.now();
          fusionRef.current!.onGyro(rate, now);
          gyroRef.current.onGyro(rate, now, fusionRef.current!.gyroSign);
        }
      }
      const detector = detectorRef.current;
      const steps = detector.push(a.x, a.y, a.z, e.timeStamp);
      // Each step moves by its own measured length.
      for (let i = 0; i < steps; i += 1) applyStep(detector.lastStepLengthM);
    };
    motionListenerRef.current = onMotion;
    window.addEventListener('devicemotion', onMotion, true);

    // The facing arrow follows the fused direction, not just the compass.
    headingTimerRef.current = setInterval(
      () => setFusedHeading(fusionRef.current!.heading(performance.now())),
      HEADING_UI_MS,
    );

    // Desktop browsers define DeviceMotionEvent but never fire it.
    noMotionTimerRef.current = setTimeout(() => {
      if (!sawMotion) {
        detachMotion();
        setStatus('SENSORS_UNAVAILABLE');
      }
    }, NO_MOTION_TIMEOUT_MS);
  }, [applyStep, detachMotion, requestHeading]);

  const stopTracking = useCallback(() => {
    detachMotion();
    setFusedHeading(null);
    setStatus(posRef.current ? 'READY' : 'NO_ANCHOR');
  }, [detachMotion]);

  useEffect(
    () => () => {
      detachMotion();
      if (walkingTimerRef.current) clearTimeout(walkingTimerRef.current);
    },
    [detachMotion],
  );

  // Fused uncertainty: grows ~5% of the distance walked, shrinks with each GPS fix.
  const accuracyM = Math.round(uncertaintyM * 10) / 10;
  // Re-check GPS freshness now and then (a fix that stops arriving goes stale).
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!gps) return;
    const t = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, [gps]);
  const gpsLive = gps != null && Date.now() - gps.at < GPS_FRESH_MS;

  const floorId = position?.floorId;
  const offset = floorId ? offsetFor(floorId) : null;
  // Which way the phone points on the plan right now (fused while tracking, else compass).
  const liveHeading = fusedHeading ?? heading;
  const phoneBearing = liveHeading != null && offset != null ? normDeg(liveHeading + offset) : null;
  const routeBearing = routeProgress ? currentRouteBearing() : null;
  const planUpKnown = floorId ? planUpRef.current(floorId) != null : false;

  return {
    position,
    anchorLabel,
    status,
    stepCount,
    metresSinceAnchor,
    accuracyM,
    /** A recent GPS fix is being fused in (outdoors). */
    gpsLive,
    gpsAccuracyM: gpsLive ? Math.round(gps!.accuracyM) : null,
    heading,
    routeProgress,
    /** OK / SIDEWAYS / WRONG_WAY / MISSED_TURN / WRONG_TURN; UNKNOWN without a usable direction. */
    direction,
    /** For MISSED_TURN / WRONG_TURN: which way the route turns at that corner. */
    turnHint,
    /** False while the position follows the real walk off the route. */
    followingRoute,
    isWalking,
    compassReliable,
    /** Where the last step's direction came from (compass, route-aligned gyro, …). */
    headingSource,
    /** Length of the last step (m), measured from the accelerometer. */
    stepLengthM,
    /** Plan bearing the phone points to now; null without compass or alignment. */
    phoneBearing,
    /** Plan bearing of the route at the current position. */
    routeBearing,
    /** Plan bearing of the last steps (smoothed). */
    lastStepBearing,
    /** Where the compass→plan alignment comes from. */
    alignment: planUpKnown ? ('plan' as const) : patientOffset != null ? ('patient' as const) : null,
    anchor,
    setRoute,
    gpsFix,
    confirmFloorChange,
    calibrateToRoute,
    startTracking,
    stopTracking,
    /** Debug only: behave as if one real step was detected (optionally in a plan direction). */
    simulateStep: applyStep,
  };
}
