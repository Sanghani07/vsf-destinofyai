import { bearingOf, toMetres, type FloorScale } from './geometry';

// A route as a walkable polyline, measured in real metres, split into
// per-floor "stretches". Progress along the route is a single number of
// metres; the live dot is always a point ON the route (map matching), so
// sensor noise can move it forward/back but never off the corridor.
//
// A floor change (lift/stairs) ends a stretch. Tracking pauses at the end of
// a stretch until the patient confirms they reached the next floor — the web
// has no barometer to detect it.

export interface TrackPoint {
  x: number; // fraction of plan width
  y: number; // fraction of plan height (down)
  floorId: string;
  locationId?: string;
}

export interface Stretch {
  floorId: string;
  startIdx: number;
  endIdx: number; // inclusive
  startM: number;
  endM: number;
}

export interface TrackPosition {
  x: number;
  y: number;
  floorId: string;
}

export class RouteTrack {
  readonly points: TrackPoint[];
  /** Cumulative metres at each point. Floor-change hops add 0 m. */
  readonly cum: number[];
  readonly stretches: Stretch[];

  constructor(points: TrackPoint[], scaleFor: (floorId: string) => FloorScale) {
    if (points.length === 0) throw new Error('RouteTrack needs at least one point');
    this.points = points;
    this.cum = [0];
    this.stretches = [];

    let start = 0;
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1]!;
      const b = points[i]!;
      if (a.floorId !== b.floorId) {
        this.cum.push(this.cum[i - 1]!);
        this.stretches.push(this.makeStretch(start, i - 1));
        start = i;
        continue;
      }
      const s = scaleFor(a.floorId);
      const [ax, ay] = toMetres(a.x, a.y, s);
      const [bx, by] = toMetres(b.x, b.y, s);
      this.cum.push(this.cum[i - 1]! + Math.hypot(bx - ax, by - ay));
    }
    this.stretches.push(this.makeStretch(start, points.length - 1));
  }

  private makeStretch(startIdx: number, endIdx: number): Stretch {
    return {
      floorId: this.points[startIdx]!.floorId,
      startIdx,
      endIdx,
      startM: this.cum[startIdx]!,
      endM: this.cum[endIdx]!,
    };
  }

  get totalM(): number {
    return this.cum[this.cum.length - 1]!;
  }

  clampToStretch(k: number, progressM: number): number {
    const s = this.stretches[k]!;
    return Math.min(s.endM, Math.max(s.startM, progressM));
  }

  /** Index i of the segment [i, i+1] containing progress within stretch k. */
  private segmentIndex(k: number, progressM: number): number {
    const s = this.stretches[k]!;
    if (s.startIdx === s.endIdx) return s.startIdx;
    for (let i = s.startIdx; i < s.endIdx; i += 1) {
      if (progressM <= this.cum[i + 1]!) return i;
    }
    return s.endIdx - 1;
  }

  pointAt(k: number, progressM: number): TrackPosition {
    const s = this.stretches[k]!;
    const p = this.clampToStretch(k, progressM);
    if (s.startIdx === s.endIdx) {
      const only = this.points[s.startIdx]!;
      return { x: only.x, y: only.y, floorId: only.floorId };
    }
    const i = this.segmentIndex(k, p);
    const a = this.points[i]!;
    const b = this.points[i + 1]!;
    const len = this.cum[i + 1]! - this.cum[i]!;
    const t = len > 0 ? (p - this.cum[i]!) / len : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, floorId: s.floorId };
  }

  /** Direction of travel along the route at this progress (degrees, plan space). */
  bearingAt(k: number, progressM: number, scaleFor: (floorId: string) => FloorScale): number | null {
    const s = this.stretches[k]!;
    if (s.startIdx === s.endIdx) return null;
    const i = this.segmentIndex(k, this.clampToStretch(k, progressM));
    const a = this.points[i]!;
    const b = this.points[i + 1]!;
    const sc = scaleFor(s.floorId);
    const [ax, ay] = toMetres(a.x, a.y, sc);
    const [bx, by] = toMetres(b.x, b.y, sc);
    if (ax === bx && ay === by) return null;
    return bearingOf(bx - ax, by - ay);
  }

  /** Plan bearing of segment [i, i+1], or null if it has zero length. */
  segmentBearing(i: number, scaleFor: (floorId: string) => FloorScale): number | null {
    const a = this.points[i];
    const b = this.points[i + 1];
    if (!a || !b || a.floorId !== b.floorId) return null;
    const sc = scaleFor(a.floorId);
    const [ax, ay] = toMetres(a.x, a.y, sc);
    const [bx, by] = toMetres(b.x, b.y, sc);
    if (Math.hypot(bx - ax, by - ay) < 1e-6) return null;
    return bearingOf(bx - ax, by - ay);
  }

  /**
   * The segment the patient is on, for direction checks. At a corner it is
   * the NEXT segment — standing exactly on a corner you should head the new
   * way — with the previous segment's bearing as `prevBearing`.
   * prev/next bearings are only given when the bend is a real corner.
   */
  segmentAt(
    k: number,
    progressM: number,
    scaleFor: (floorId: string) => FloorScale,
    minCornerDeg = 30,
  ): {
    i: number;
    startM: number;
    endM: number;
    bearing: number | null;
    prevBearing: number | null;
    nextBearing: number | null;
    /** Start (m) of the previous non-empty segment, if any. */
    prevStartM: number | null;
  } {
    const s = this.stretches[k]!;
    const p = this.clampToStretch(k, progressM);
    // Non-empty segments of this stretch.
    const segs: number[] = [];
    for (let i = s.startIdx; i < s.endIdx; i += 1) {
      if (this.cum[i + 1]! - this.cum[i]! > 1e-6) segs.push(i);
    }
    if (segs.length === 0) {
      return { i: s.startIdx, startM: s.startM, endM: s.endM, bearing: null, prevBearing: null, nextBearing: null, prevStartM: null };
    }
    let j = 0;
    for (let n = 0; n < segs.length; n += 1) {
      if (this.cum[segs[n]!]! <= p + 1e-6) j = n;
    }
    const i = segs[j]!;
    const bearing = this.segmentBearing(i, scaleFor);
    const corner = (other: number | null) => {
      if (other == null || bearing == null) return null;
      let d = Math.abs(other - bearing) % 360;
      if (d > 180) d = 360 - d;
      return d >= minCornerDeg ? other : null;
    };
    return {
      i,
      startM: this.cum[i]!,
      endM: this.cum[i + 1]!,
      bearing,
      prevBearing: j > 0 ? corner(this.segmentBearing(segs[j - 1]!, scaleFor)) : null,
      nextBearing: j < segs.length - 1 ? corner(this.segmentBearing(segs[j + 1]!, scaleFor)) : null,
      prevStartM: j > 0 ? this.cum[segs[j - 1]!]! : null,
    };
  }

  /** Last waypoint index the patient has reached (within `toleranceM`). */
  passedIndex(k: number, progressM: number, toleranceM = 0.5): number {
    const s = this.stretches[k]!;
    let idx = s.startIdx;
    for (let i = s.startIdx; i <= s.endIdx; i += 1) {
      if (this.cum[i]! <= progressM + toleranceM) idx = i;
    }
    return idx;
  }

  /** Nearest point on the route to (x, y) on the given floor, as stretch + progress. */
  project(
    floorId: string,
    x: number,
    y: number,
    scaleFor: (floorId: string) => FloorScale,
  ): { stretch: number; progressM: number; distanceM: number } | null {
    let best: { stretch: number; progressM: number; distanceM: number } | null = null;
    this.stretches.forEach((s, k) => {
      if (s.floorId !== floorId) return;
      const sc = scaleFor(floorId);
      const [px, py] = toMetres(x, y, sc);
      if (s.startIdx === s.endIdx) {
        const [ax, ay] = toMetres(this.points[s.startIdx]!.x, this.points[s.startIdx]!.y, sc);
        const d = Math.hypot(px - ax, py - ay);
        if (!best || d < best.distanceM) best = { stretch: k, progressM: s.startM, distanceM: d };
        return;
      }
      for (let i = s.startIdx; i < s.endIdx; i += 1) {
        const [ax, ay] = toMetres(this.points[i]!.x, this.points[i]!.y, sc);
        const [bx, by] = toMetres(this.points[i + 1]!.x, this.points[i + 1]!.y, sc);
        const dx = bx - ax;
        const dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        const t = lenSq > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
        const d = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
        if (!best || d < best.distanceM) {
          best = { stretch: k, progressM: this.cum[i]! + Math.sqrt(lenSq) * t, distanceM: d };
        }
      }
    });
    return best;
  }
}
