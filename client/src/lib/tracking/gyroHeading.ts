import { angleDiff, normDeg } from './geometry';

// Walking direction from the gyroscope alone, in PLAN bearings — the
// map-aided half of pedestrian dead reckoning.
//
// Indoors the compass is often useless (steel frames, lifts, MRI rooms) and
// without "map north" a compass reading can't be put on the plan at all.
// The gyroscope doesn't care about either: it measures how far the patient
// turned. What it can't tell is where they started facing, and it drifts a
// few degrees a minute. The route fixes both:
//   - when the walk starts we know the patient sets off along the route, so
//     the gyro is aligned to the corridor's direction (align),
//   - every confirmed step along a corridor pulls it back onto that corridor
//     (nudge) — map matching cancels the drift,
//   - a turn at a corner is measured by the gyro, so the dot goes round the
//     corner when the patient really turns.
// While the compass is trustworthy the gyro is kept in step with it, so a
// handover in the middle of the walk doesn't jump.

export interface GyroHeadingOptions {
  /** Gyro sample older than this = gyro stopped: no heading. */
  freshMs?: number;
}

export class GyroHeading {
  private h: number | null = null;
  private lastAt = -Infinity;
  private readonly freshMs: number;

  constructor(opts: GyroHeadingOptions = {}) {
    this.freshMs = opts.freshMs ?? 500;
  }

  reset(): void {
    this.h = null;
  }

  get aligned(): boolean {
    return this.h != null;
  }

  /**
   * Gyro turn rate around the vertical (deg/s, raw sign) at tMs. `sign`
   * turns it clockwise-positive (HeadingFusion learns it per device).
   */
  onGyro(rateDegS: number, tMs: number, sign: 1 | -1): void {
    if (!Number.isFinite(rateDegS)) return;
    const dtS = Number.isFinite(this.lastAt) ? (tMs - this.lastAt) / 1000 : 0;
    this.lastAt = tMs;
    if (this.h == null || dtS <= 0 || dtS > 0.5) return;
    this.h = normDeg(this.h + sign * rateDegS * dtS);
  }

  /** Sets the heading outright (walk starting along a known corridor). */
  align(bearing: number): void {
    this.h = normDeg(bearing);
  }

  /** Pulls the heading part-way (0–1) towards a trusted bearing — drift correction. */
  nudge(bearing: number, k: number): void {
    if (this.h == null) {
      this.h = normDeg(bearing);
      return;
    }
    this.h = normDeg(this.h + Math.min(1, Math.max(0, k)) * angleDiff(bearing, this.h));
  }

  /** Current plan bearing, or null when not aligned yet or the gyro has gone quiet. */
  heading(tMs: number): number | null {
    if (this.h == null || tMs - this.lastAt > this.freshMs) return null;
    return this.h;
  }
}
