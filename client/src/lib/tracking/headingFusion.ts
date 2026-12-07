import { angleDiff, normDeg } from './geometry';

// Fuses the compass (absolute but slow and easily disturbed indoors by steel,
// lifts and equipment) with the gyroscope (instant and immune to magnets, but
// drifts a few degrees a minute) into one walking direction:
//   - the gyro moves the heading the moment the patient turns,
//   - the compass slowly pulls it back to true north (complementary filter).
//
// A heading is only reported while it is FRESH. When neither sensor has
// spoken recently, callers get null and must not guess — reusing an old
// reading is exactly what made the dot keep going straight after a turn.

export interface HeadingFusionOptions {
  /** Time constant (s) of the compass correction. */
  compassTauS?: number;
  /** Compass reading older than this = stale (when no gyro). */
  compassFreshMs?: number;
  /** With a live gyro, how long the heading stays usable without a compass fix. */
  gyroCoastMs?: number;
  /** Gyro sample older than this = gyro stopped. */
  gyroFreshMs?: number;
  /** Starting guess for the gyro sign (+1 or −1), learned against the compass later. */
  initialSign?: 1 | -1;
}

const DEFAULTS: Required<HeadingFusionOptions> = {
  compassTauS: 2,
  compassFreshMs: 1500,
  gyroCoastMs: 30_000,
  gyroFreshMs: 500,
  initialSign: -1,
};

export class HeadingFusion {
  private readonly o: Required<HeadingFusionOptions>;
  private h: number | null = null;
  private lastCompassAt = -Infinity;
  private lastCompassSampleAt = -Infinity;
  private lastGyroAt = -Infinity;
  private sign: 1 | -1;
  private signVotes = 0;
  // Sign learning: compass heading and raw gyro turn over ~0.5 s windows.
  private refCompass: { h: number; t: number } | null = null;
  private rawTurnSinceRef = 0;

  constructor(opts: HeadingFusionOptions = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.sign = this.o.initialSign;
  }

  reset(): void {
    this.h = null;
    this.lastCompassAt = -Infinity;
    this.lastCompassSampleAt = -Infinity;
    this.lastGyroAt = -Infinity;
    this.refCompass = null;
    this.rawTurnSinceRef = 0;
  }

  /** Compass reading (deg clockwise from north). `trusted` = accuracy acceptable. */
  onCompass(heading: number, tMs: number, trusted = true): void {
    if (!trusted || !Number.isFinite(heading)) return;
    const prevSample = this.lastCompassSampleAt;
    this.lastCompassSampleAt = tMs;
    this.lastCompassAt = tMs;
    this.learnSign(heading, tMs);

    if (this.h == null || !this.gyroActive(tMs)) {
      // No gyro: the compass is all we have.
      this.h = normDeg(heading);
      return;
    }
    const dtS = Number.isFinite(prevSample) ? Math.min(1, Math.max(0, (tMs - prevSample) / 1000)) : 0.05;
    const k = 1 - Math.exp(-dtS / this.o.compassTauS);
    this.h = normDeg(this.h + k * angleDiff(heading, this.h));
  }

  /** Gyro turn rate around the vertical (deg/s, raw sign), sampled at tMs. */
  onGyro(rateDegS: number, tMs: number): void {
    if (!Number.isFinite(rateDegS)) return;
    const dtS = Number.isFinite(this.lastGyroAt) ? (tMs - this.lastGyroAt) / 1000 : 0;
    this.lastGyroAt = tMs;
    if (dtS <= 0 || dtS > 0.5) return;
    this.rawTurnSinceRef += rateDegS * dtS;
    if (this.h != null) this.h = normDeg(this.h + this.sign * rateDegS * dtS);
  }

  private gyroActive(tMs: number): boolean {
    return tMs - this.lastGyroAt <= this.o.gyroFreshMs;
  }

  private learnSign(heading: number, tMs: number): void {
    if (!this.refCompass) {
      this.refCompass = { h: heading, t: tMs };
      this.rawTurnSinceRef = 0;
      return;
    }
    if (tMs - this.refCompass.t < 500) return;
    const dc = angleDiff(heading, this.refCompass.h);
    const dg = this.rawTurnSinceRef;
    // Only a clear turn seen by both sensors is evidence.
    if (Math.abs(dc) > 20 && Math.abs(dg) > 20 && this.gyroActive(tMs)) {
      this.signVotes += Math.sign(dc) === Math.sign(dg) ? 1 : -1;
      if (this.signVotes >= 2) this.sign = 1;
      else if (this.signVotes <= -2) this.sign = -1;
    }
    this.refCompass = { h: heading, t: tMs };
    this.rawTurnSinceRef = 0;
  }

  /** Current heading, or null when no sensor has been heard from recently. */
  heading(tMs: number): number | null {
    if (this.h == null) return null;
    const compassFresh = tMs - this.lastCompassAt <= this.o.compassFreshMs;
    const gyroCoasting = this.gyroActive(tMs) && tMs - this.lastCompassAt <= this.o.gyroCoastMs;
    return compassFresh || gyroCoasting ? this.h : null;
  }

  get gyroSign(): 1 | -1 {
    return this.sign;
  }
}
