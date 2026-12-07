import { describe, expect, test } from 'vitest';
import { GyroHeading } from '../gyroHeading';
import { RouteTrack } from '../routeTrack';
import { MIN_CORNER_DEG, judgeStep } from '../direction';
import { angleDiff } from '../geometry';
import { isIOS } from '@/hooks/useIndoorPositioning';

const HZ = 50;
const DT = 1000 / HZ;

/** Feeds `seconds` of gyro samples turning at `rate` deg/s; returns the end time. */
function spin(g: GyroHeading, t0: number, seconds: number, rate: number, sign: 1 | -1 = 1): number {
  let t = t0;
  for (let i = 0; i < seconds * HZ; i += 1) {
    t += DT;
    g.onGyro(rate, t, sign);
  }
  return t;
}

describe('GyroHeading', () => {
  test('has no heading until aligned, then follows the gyro turn', () => {
    const g = new GyroHeading();
    let t = spin(g, 0, 0.2, 0);
    expect(g.heading(t)).toBeNull();
    g.align(90);
    t = spin(g, t, 1, -90); // a left turn of 90° in a second
    expect(angleDiff(g.heading(t)!, 0)).toBeCloseTo(0, 0);
  });

  test('the learned sign turns raw rates the right way', () => {
    const g = new GyroHeading();
    const t0 = spin(g, 0, 0.1, 0); // samples already flowing
    g.align(0);
    const t = spin(g, t0, 1, 45, -1); // raw +45°/s, device reports it inverted
    expect(angleDiff(g.heading(t)!, 315)).toBeCloseTo(0, 0);
  });

  test('goes quiet when the gyro stops reporting', () => {
    const g = new GyroHeading();
    g.align(10);
    const t = spin(g, 0, 0.5, 0);
    expect(g.heading(t + 100)).toBe(10);
    expect(g.heading(t + 2000)).toBeNull();
  });

  test('nudge pulls part-way towards a bearing, across the 0/360 wrap', () => {
    const g = new GyroHeading();
    g.align(350);
    g.nudge(10, 0.5);
    const t = spin(g, 0, 0.1, 0);
    expect(g.heading(t)).toBeCloseTo(0, 5);
  });
});

describe('map-aided PDR walk with the gyroscope only (no compass)', () => {
  // L-shaped route on a 100 m × 100 m plan: 40 m east, then 40 m north.
  const scale = () => ({ widthM: 100, heightM: 100 });
  const route = [
    { x: 0.1, y: 0.5, floorId: 'F' },
    { x: 0.5, y: 0.5, floorId: 'F' },
    { x: 0.5, y: 0.1, floorId: 'F' },
  ];

  /** The engine's on-route step logic (useIndoorPositioning, following the route). */
  function walk(opts: { driftDegS: number; turnAfterM: number }) {
    const track = new RouteTrack(route, scale);
    const g = new GyroHeading();
    let t = 0;
    let p = 0;
    let walked = 0;
    let turned = false;
    const stride = 0.7;
    for (let step = 0; step < 200 && p < track.totalM - 0.01; step += 1) {
      // 0.5 s per step of gyro samples: drift, plus the real left turn once.
      const turnNow = !turned && walked >= opts.turnAfterM;
      t = spin(g, t, 0.5, opts.driftDegS + (turnNow ? -180 : 0)); // −90° over 0.5 s
      if (turnNow) turned = true;
      walked += stride;

      const seg = track.segmentAt(0, p, scale, MIN_CORNER_DEG);
      if (!g.aligned && seg.bearing != null) g.align(seg.bearing);
      const bearing = g.heading(t);
      const j = judgeStep(bearing, {
        bearing: seg.bearing,
        prevBearing: seg.prevBearing,
        nextBearing: seg.nextBearing,
        fromStartM: p - seg.startM,
        toEndM: seg.endM - p,
        approachZoneM: 3,
      });
      if (j.verdict !== 'OK') continue; // the dot holds; the test checks it never gets stuck
      const from = j.takeTurn ? seg.endM : p;
      let next = from + stride;
      if (!j.takeTurn && seg.nextBearing != null) next = Math.min(next, seg.endM);
      p = track.clampToStretch(0, next);
      const along = j.takeTurn ? seg.nextBearing : seg.bearing;
      if (along != null) g.nudge(along, j.takeTurn ? 0.6 : 0.2);
    }
    return { p, total: track.totalM, end: track.pointAt(0, p) };
  }

  test('reaches the destination: the dot waits at the corner and goes round when the patient turns', () => {
    const r = walk({ driftDegS: 0, turnAfterM: 40 });
    expect(r.p).toBeCloseTo(r.total, 1);
    expect(r.end.x).toBeCloseTo(0.5, 2);
    expect(r.end.y).toBeCloseTo(0.1, 2);
  });

  test('a drifting gyro (2°/s ≈ 120°/min) is held on the corridor by map matching', () => {
    const r = walk({ driftDegS: 2, turnAfterM: 40 });
    expect(r.p).toBeCloseTo(r.total, 1);
  });

  test('turning a few metres early (step-length error) still takes the corner', () => {
    const r = walk({ driftDegS: 0, turnAfterM: 38 });
    expect(r.p).toBeCloseTo(r.total, 1);
  });
});

describe('isIOS (gyro turn sign)', () => {
  test('recognises iPhone / iPad, and not Android or desktop Chrome', () => {
    expect(isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15', 5)).toBe(true);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5)).toBe(true); // iPadOS
    expect(isIOS('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36', 5)).toBe(false);
    expect(isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/129.0', 0)).toBe(false);
  });
});
