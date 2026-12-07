import { angleDiff, circularMean } from './geometry';

// Judges whether the patient is walking along the route, sideways off it,
// the wrong way, or took a junction wrongly, from the direction of their
// steps (fused compass + gyro, see headingFusion.ts).

export type DirectionVerdict =
  | 'UNKNOWN'
  | 'OK'
  | 'SIDEWAYS'
  | 'WRONG_WAY'
  /** Walked straight past a corner where the route turns. */
  | 'MISSED_TURN'
  /** Turned at a junction, but not the way the route turns. */
  | 'WRONG_TURN';

export type TurnSide = 'left' | 'right';

/** Within this of the route direction = on track. */
export const ON_TRACK_DEG = 45;
/** Beyond this = walking the opposite way. Between the two = sideways. */
export const WRONG_WAY_DEG = 120;
/** A change of direction bigger than this between steps is a real turn: react to it now, don't average it away. */
export const SHARP_TURN_DEG = 70;
/** Route bends smaller than this are not junctions. */
export const MIN_CORNER_DEG = 30;
/** How close to a corner (m) a turn counts as taking that corner. */
export const TURN_ZONE_M = 3;
/** Consecutive bad steps before the dot leaves the route and warns. */
export const WRONG_WAY_STEPS = 2;
export const SIDEWAYS_STEPS = 2;

export function classify(stepBearing: number, routeBearing: number): 'OK' | 'SIDEWAYS' | 'WRONG_WAY' {
  const d = Math.abs(angleDiff(stepBearing, routeBearing));
  if (d <= ON_TRACK_DEG) return 'OK';
  if (d <= WRONG_WAY_DEG) return 'SIDEWAYS';
  return 'WRONG_WAY';
}

/** Which way the route turns going from bearing `from` to bearing `to`; null if it doesn't. */
export function turnSide(from: number, to: number): TurnSide | null {
  const d = angleDiff(to, from);
  if (Math.abs(d) < MIN_CORNER_DEG) return null;
  return d > 0 ? 'right' : 'left';
}

/** Where the patient is on the current route segment. */
export interface SegmentContext {
  bearing: number | null;
  /** Bearing of the previous segment when there's a real corner between them. */
  prevBearing: number | null;
  /** Bearing of the next segment when there's a real corner between them. */
  nextBearing: number | null;
  /** Metres since the start of this segment (the last corner). */
  fromStartM: number;
  /** Metres left to the end of this segment (the next corner). */
  toEndM: number;
  /**
   * How early (m before the corner) a turn still counts as taking it — the
   * dot's distance along a long corridor can be a few metres off. Default TURN_ZONE_M.
   */
  approachZoneM?: number;
}

export interface StepJudgement {
  verdict: DirectionVerdict;
  /** The patient turned early into the next segment — move the dot around the corner. */
  takeTurn: boolean;
  /** For MISSED_TURN / WRONG_TURN: which way the route goes at that corner. */
  turn: TurnSide | null;
}

export function judgeStep(stepBearing: number | null, ctx: SegmentContext): StepJudgement {
  const none = { takeTurn: false, turn: null };
  if (stepBearing == null || ctx.bearing == null) return { verdict: 'UNKNOWN', ...none };

  const here = classify(stepBearing, ctx.bearing);
  if (here === 'OK') return { verdict: 'OK', ...none };

  // Approaching a corner and already turned the way the route goes.
  if (ctx.nextBearing != null && ctx.toEndM <= (ctx.approachZoneM ?? TURN_ZONE_M)) {
    if (classify(stepBearing, ctx.nextBearing) === 'OK') return { verdict: 'OK', takeTurn: true, turn: null };
    if (here !== 'WRONG_WAY') {
      return { verdict: 'WRONG_TURN', takeTurn: false, turn: turnSide(ctx.bearing, ctx.nextBearing) };
    }
  }

  // At / just past a corner.
  if (ctx.prevBearing != null && ctx.fromStartM <= TURN_ZONE_M) {
    const vsPrev = classify(stepBearing, ctx.prevBearing);
    const turn = turnSide(ctx.prevBearing, ctx.bearing);
    if (vsPrev === 'OK') return { verdict: 'MISSED_TURN', takeTurn: false, turn };
    // Heading back down the corridor you came from.
    if (vsPrev === 'WRONG_WAY') return { verdict: 'WRONG_WAY', ...none };
    return { verdict: 'WRONG_TURN', takeTurn: false, turn };
  }

  return { verdict: here, ...none };
}

/**
 * Last few step bearings (plan space). The mean smooths a phone swinging in
 * the hand; erratic jumps between steps mean the compass is being disturbed
 * (steel, lifts, medical equipment) and shouldn't be trusted.
 *
 * A sharp change (a real turn) clears the older bearings so the turn is seen
 * on the very next step instead of being averaged away.
 */
export class HeadingWindow {
  private readonly size: number;
  private values: number[] = [];
  private jumps: number[] = [];

  constructor(size = 3) {
    this.size = size;
  }

  clear(): void {
    this.values = [];
    this.jumps = [];
  }

  push(bearing: number): void {
    const m = this.mean();
    if (m != null && Math.abs(angleDiff(bearing, m)) > SHARP_TURN_DEG) {
      const last = this.values[this.values.length - 1]!;
      this.jumps.push(Math.abs(angleDiff(bearing, last)) > 100 ? 1 : 0);
      this.values = [];
    } else {
      this.jumps.push(0);
    }
    if (this.jumps.length > this.size + 1) this.jumps.shift();
    this.values.push(bearing);
    if (this.values.length > this.size) this.values.shift();
  }

  get count(): number {
    return this.values.length;
  }

  /** Circular mean of the most recent bearings since the last turn, or null if none. */
  mean(): number | null {
    return this.values.length ? circularMean(this.values) : null;
  }

  /** False when 2+ of the recent step-to-step changes exceed 100° (magnetic interference, not walking). */
  reliable(): boolean {
    return this.jumps.reduce((a, b) => a + b, 0) < 2;
  }
}
