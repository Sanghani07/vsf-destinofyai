import { describe, expect, test } from 'vitest';
import { StepDetector, weinbergStride } from '../stepDetector';

const HZ = 50;
const DT = 1000 / HZ;
const G = 9.81;

// Deterministic pseudo-random jitter so tests never flake.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296 - 0.5;
  };
}

function feed(det: StepDetector, seconds: number, sample: (tSec: number) => [number, number, number], t0 = 0) {
  let steps = 0;
  const n = Math.round(seconds * HZ);
  for (let i = 0; i < n; i += 1) {
    const t = t0 + i * DT;
    const [x, y, z] = sample(t / 1000);
    steps += det.push(x, y, z, t);
  }
  return steps;
}

describe('StepDetector', () => {
  test('phone held still in the hand (±0.3 m/s² jitter) produces no steps', () => {
    const r = rng(1);
    const steps = feed(new StepDetector(), 30, () => [r() * 0.6, r() * 0.6, G + r() * 0.6]);
    expect(steps).toBe(0);
  });

  test('a single bump (tap / pocket shuffle) is not a step', () => {
    const det = new StepDetector();
    const steps = feed(det, 6, (t) => [0, 0, G + (t > 3 && t < 3.1 ? 4 : 0)]);
    expect(steps).toBe(0);
  });

  test('the very first sample never counts as a step (old bug: 0 vs 9.81 baseline)', () => {
    const det = new StepDetector();
    expect(det.push(0, 0, 0, 0)).toBe(0);
    expect(feed(det, 2, () => [0, 0, 0], DT)).toBe(0);
  });

  test('10 s of walking at 2 steps/s counts ~20 steps', () => {
    const r = rng(2);
    const steps = feed(new StepDetector(), 10, (t) => [
      r() * 0.4,
      r() * 0.4,
      G + 2.5 * Math.sin(2 * Math.PI * 2 * t) + r() * 0.4,
    ]);
    expect(steps).toBeGreaterThanOrEqual(18);
    expect(steps).toBeLessThanOrEqual(21);
  });

  test('works with the phone held tilted (gravity split across axes)', () => {
    // Phone tilted ~50° towards the user: gravity is shared by y and z, and the
    // walking bounce (vertical) is shared the same way.
    const tilt = (50 * Math.PI) / 180;
    const steps = feed(new StepDetector(), 10, (t) => {
      const v = G + 2.5 * Math.sin(2 * Math.PI * 1.8 * t);
      return [0, v * Math.sin(tilt), v * Math.cos(tilt)];
    });
    expect(steps).toBeGreaterThanOrEqual(16);
    expect(steps).toBeLessThanOrEqual(19);
  });

  test('stopping for a while then walking again needs re-confirmation, no phantom steps', () => {
    const det = new StepDetector();
    const walk = (t: number): [number, number, number] => [0, 0, G + 2.5 * Math.sin(2 * Math.PI * 2 * t)];
    const a = feed(det, 5, walk);
    const pause = feed(det, 5, () => [0, 0, G], 5000);
    const b = feed(det, 5, walk, 10000);
    expect(a).toBeGreaterThanOrEqual(8);
    expect(pause).toBe(0);
    expect(b).toBeGreaterThanOrEqual(8);
  });
});

describe('step length (Weinberg)', () => {
  // Average measured length over 10 s of walking with a given bounce amplitude.
  function meanStride(amplitude: number, hz = 2): { steps: number; mean: number } {
    const det = new StepDetector();
    const r = rng(7);
    let steps = 0, total = 0;
    const n = 10 * HZ;
    for (let i = 0; i < n; i += 1) {
      const t = i * DT;
      const s = det.push(r() * 0.3, r() * 0.3, G + amplitude * Math.sin(2 * Math.PI * hz * (t / 1000)), t);
      for (let k = 0; k < s; k += 1) { steps += 1; total += det.lastStepLengthM; }
    }
    return { steps, mean: steps ? total / steps : 0 };
  }

  test('a gentle walk takes shorter steps than a brisk one', () => {
    const gentle = meanStride(1.5);
    const brisk = meanStride(4);
    expect(gentle.steps).toBeGreaterThan(10);
    expect(brisk.steps).toBeGreaterThan(10);
    expect(brisk.mean).toBeGreaterThan(gentle.mean + 0.08);
  });

  test('step lengths stay in a human range', () => {
    for (const a of [1.2, 2.5, 5, 12]) {
      const { mean } = meanStride(a);
      expect(mean).toBeGreaterThanOrEqual(0.45);
      expect(mean).toBeLessThanOrEqual(0.95);
    }
  });

  test('a normal walk measures about 0.6–0.85 m per step', () => {
    const { mean } = meanStride(2.5);
    expect(mean).toBeGreaterThan(0.6);
    expect(mean).toBeLessThan(0.85);
  });

  test('weinbergStride clamps and grows with the bounce', () => {
    expect(weinbergStride(0, 0.5, 0.45, 0.95)).toBe(0.45);
    expect(weinbergStride(1000, 0.5, 0.45, 0.95)).toBe(0.95);
    expect(weinbergStride(4, 0.5, 0.45, 0.95)).toBeCloseTo(0.5 * Math.SQRT2, 5);
  });
});
