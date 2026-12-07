// Walking-step detector for DeviceMotion samples.
//
// Why not a plain threshold: a phone held still in the hand wobbles by a few
// tenths of a m/s², and any single bump (a tap, a pocket shuffle) spikes once.
// A real walk is a repeating rise-then-fall of roughly ±1–3 m/s² every
// 0.3–2 s. So we:
//   1. track the slowly-varying mean magnitude (gravity + device bias),
//   2. smooth the deviation from it,
//   3. count a step only on a rise above +RISE followed by a fall below FALL,
//   4. only start emitting once two candidate steps arrive within MAX_GAP —
//      a lone bump never becomes a step.
//
// Step LENGTH (Weinberg model): a longer, faster stride bounces harder, so
// each step's length ≈ K · ⁴√(peak − valley of the bounce), clamped to a
// human range. A fixed 0.7 m drifted badly for short or tall patients and
// for slow / brisk walks.
//
// Feed it accelerationIncludingGravity. With gravity removed the magnitude
// loses the up/down sign of the bounce, each stride shows up as two bumps
// closer than MIN_INTERVAL, and steps are missed.

export interface StepDetectorOptions {
  riseThreshold?: number; // m/s² above the running mean
  fallThreshold?: number; // m/s² (negative) below the running mean
  minIntervalMs?: number; // fastest plausible cadence
  maxIntervalMs?: number; // slower than this = the walk stopped
  confirmSteps?: number; // candidates needed before a walk is believed
  warmupSamples?: number; // let the running mean settle first
  weinbergK?: number; // step length = K · ⁴√(peak − valley), metres
  minStrideM?: number;
  maxStrideM?: number;
  defaultStrideM?: number; // before the first measured step
}

const DEFAULTS: Required<StepDetectorOptions> = {
  riseThreshold: 1.0,
  fallThreshold: -0.5,
  minIntervalMs: 300,
  maxIntervalMs: 2000,
  confirmSteps: 2,
  warmupSamples: 25,
  weinbergK: 0.5,
  minStrideM: 0.45,
  maxStrideM: 0.95,
  defaultStrideM: 0.7,
};

/** Weinberg step length (m) from the bounce's peak-to-valley (m/s²), clamped to [min, max]. */
export function weinbergStride(peakToValley: number, k: number, min: number, max: number): number {
  if (!(peakToValley > 0)) return min;
  return Math.min(max, Math.max(min, k * Math.pow(peakToValley, 0.25)));
}

export class StepDetector {
  private readonly o: Required<StepDetectorOptions>;
  private mean: number | null = null;
  private smooth = 0;
  private armed = false;
  private samples = 0;
  private lastCandidateAt = -Infinity;
  private walking = false;
  private pending = 0;
  private cycleMax = -Infinity;
  private cycleMin = Infinity;
  private stride: number;

  constructor(opts: StepDetectorOptions = {}) {
    this.o = { ...DEFAULTS, ...opts };
    this.stride = this.o.defaultStrideM;
  }

  /** Length (m) of the most recent step, from how hard it bounced. */
  get lastStepLengthM(): number {
    return this.stride;
  }

  reset(): void {
    this.mean = null;
    this.smooth = 0;
    this.armed = false;
    this.samples = 0;
    this.lastCandidateAt = -Infinity;
    this.walking = false;
    this.pending = 0;
    this.cycleMax = -Infinity;
    this.cycleMin = Infinity;
    this.stride = this.o.defaultStrideM;
  }

  /** Feeds one acceleration sample (any frame, with or without gravity). Returns steps detected now. */
  push(ax: number, ay: number, az: number, tMs: number): number {
    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    if (!Number.isFinite(mag)) return 0;

    this.mean = this.mean == null ? mag : this.mean + 0.02 * (mag - this.mean);
    this.smooth += 0.35 * (mag - this.mean - this.smooth);
    this.samples += 1;
    if (this.samples < this.o.warmupSamples) return 0;
    if (this.smooth > this.cycleMax) this.cycleMax = this.smooth;
    if (this.smooth < this.cycleMin) this.cycleMin = this.smooth;

    if (!this.armed) {
      if (this.smooth > this.o.riseThreshold) this.armed = true;
      return 0;
    }
    if (this.smooth >= this.o.fallThreshold) return 0;

    // Completed a rise → fall cycle: a candidate step.
    this.armed = false;
    this.stride = weinbergStride(this.cycleMax - this.cycleMin, this.o.weinbergK, this.o.minStrideM, this.o.maxStrideM);
    this.cycleMax = -Infinity;
    this.cycleMin = Infinity;
    const gap = tMs - this.lastCandidateAt;
    if (gap < this.o.minIntervalMs) return 0;
    this.lastCandidateAt = tMs;

    if (gap > this.o.maxIntervalMs) {
      // Too long since the last one — any walk has stopped; start confirming afresh.
      this.walking = false;
      this.pending = 1;
      return 0;
    }
    if (this.walking) return 1;

    this.pending += 1;
    if (this.pending >= this.o.confirmSteps) {
      this.walking = true;
      const n = this.pending;
      this.pending = 0;
      return n;
    }
    return 0;
  }
}
