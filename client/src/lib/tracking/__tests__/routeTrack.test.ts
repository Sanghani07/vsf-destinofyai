import { describe, expect, test } from 'vitest';
import { RouteTrack } from '../routeTrack';
import {
  angleDiff,
  bearingOf,
  circularMean,
  resolveScale,
  toMetres,
  type FloorScale,
} from '../geometry';

// Real scale of the Parul Seva Ashram 3rd-floor plan image (1383 × 1832 px,
// measured from the DWG): the WHOLE image, margins included.
const THIRD: FloorScale = { widthM: 172.26, heightM: 228.18 };
const scaleFor = () => THIRD;

describe('geometry', () => {
  test('QR 306 CA OFFICE lands where the DWG says (78.6 m, 166.3 m)', () => {
    const [xm, ym] = toMetres(0.4559738678124627, 0.728655911414854, THIRD);
    expect(xm).toBeCloseTo(78.55, 1);
    expect(ym).toBeCloseTo(166.27, 1);
  });

  test('bearings are clockwise from up on the plan (y down)', () => {
    expect(bearingOf(0, -1)).toBe(0);
    expect(bearingOf(1, 0)).toBe(90);
    expect(bearingOf(0, 1)).toBe(180);
    expect(bearingOf(-1, 0)).toBe(270);
  });

  test('angle helpers handle the 0/360 wrap', () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
    const m = circularMean([350, 10]);
    expect(Math.min(m, 360 - m)).toBeLessThan(1e-9);
  });

  test('missing scale falls back to 50 m wide, keeping the image aspect (not a square)', () => {
    const s = resolveScale(undefined, undefined, 1832 / 1383);
    expect(s.isReal).toBe(false);
    expect(s.widthM).toBe(50);
    expect(s.heightM).toBeCloseTo(66.23, 1);
    expect(resolveScale(172.26, 228.18, null)).toEqual({ widthM: 172.26, heightM: 228.18, isReal: true });
    expect(resolveScale(172.26, undefined, 1832 / 1383).heightM).toBeCloseTo(228.18, 0);
  });
});

describe('RouteTrack', () => {
  // First three waypoints of the real 306 CA OFFICE → KTU route.
  const pts = [
    { x: 0.456, y: 0.729, floorId: 'f3' },
    { x: 0.434, y: 0.729, floorId: 'f3' },
    { x: 0.43, y: 0.691, floorId: 'f3' },
  ];

  test('starts exactly at the first waypoint (the QR location)', () => {
    const t = new RouteTrack(pts, scaleFor);
    expect(t.pointAt(0, 0)).toEqual({ x: 0.456, y: 0.729, floorId: 'f3' });
  });

  test('measures segments in real metres', () => {
    const t = new RouteTrack(pts, scaleFor);
    expect(t.cum[1]).toBeCloseTo(0.022 * 172.26, 2); // ≈ 3.79 m
    expect(t.totalM).toBeGreaterThan(t.cum[1]!);
  });

  test('progress is clamped to the route — the dot can never walk off it', () => {
    const t = new RouteTrack(pts, scaleFor);
    expect(t.clampToStretch(0, -5)).toBe(0);
    expect(t.clampToStretch(0, 999)).toBeCloseTo(t.totalM);
    const end = t.pointAt(0, 999);
    expect(end.x).toBeCloseTo(0.43);
    expect(end.y).toBeCloseTo(0.691);
  });

  test('passedIndex advances only when a waypoint is actually reached', () => {
    const t = new RouteTrack(pts, scaleFor);
    expect(t.passedIndex(0, 0)).toBe(0);
    expect(t.passedIndex(0, t.cum[1]! - 1)).toBe(0);
    expect(t.passedIndex(0, t.cum[1]!)).toBe(1);
  });

  test('first segment heads left on the plan (bearing 270°)', () => {
    const t = new RouteTrack(pts, scaleFor);
    expect(t.bearingAt(0, 0.5, scaleFor)).toBeCloseTo(270, 5);
  });

  test('a floor change splits the route into stretches with a zero-length hop', () => {
    const t = new RouteTrack(
      [
        { x: 0.1, y: 0.1, floorId: 'f3' },
        { x: 0.2, y: 0.1, floorId: 'f3' }, // lift on 3rd
        { x: 0.2, y: 0.1, floorId: 'f5' }, // lift on 5th
        { x: 0.2, y: 0.3, floorId: 'f5' },
      ],
      scaleFor,
    );
    expect(t.stretches).toHaveLength(2);
    expect(t.stretches[0]).toMatchObject({ floorId: 'f3', startIdx: 0, endIdx: 1 });
    expect(t.stretches[1]).toMatchObject({ floorId: 'f5', startIdx: 2, endIdx: 3 });
    expect(t.stretches[1]!.startM).toBe(t.stretches[0]!.endM);
    // Stretch 0 cannot progress onto the 5th floor.
    expect(t.pointAt(0, 999).floorId).toBe('f3');
  });

  test('project() snaps a nearby position onto the route', () => {
    const t = new RouteTrack(pts, scaleFor);
    const hit = t.project('f3', 0.445, 0.7295, scaleFor)!;
    expect(hit.stretch).toBe(0);
    expect(hit.progressM).toBeCloseTo(0.011 * 172.26, 1);
    expect(hit.distanceM).toBeLessThan(0.2);
    expect(t.project('other-floor', 0.5, 0.5, scaleFor)).toBeNull();
  });

  test('segmentAt: at a corner you are on the NEXT segment, with the corner bearings', () => {
    // up 10 m, then right 10 m, then straight on right 10 m (not a corner)
    const sq: FloorScale = { widthM: 100, heightM: 100 };
    const t = new RouteTrack(
      [
        { x: 0.5, y: 0.5, floorId: 'f' },
        { x: 0.5, y: 0.4, floorId: 'f' },
        { x: 0.6, y: 0.4, floorId: 'f' },
        { x: 0.7, y: 0.4, floorId: 'f' },
      ],
      () => sq,
    );
    const mid = t.segmentAt(0, 5, () => sq);
    expect(mid).toMatchObject({ i: 0, bearing: 0, prevBearing: null, nextBearing: 90 });
    const corner = t.segmentAt(0, 10, () => sq);
    expect(corner).toMatchObject({ i: 1, bearing: 90, prevBearing: 0, prevStartM: 0 });
    expect(corner.nextBearing).toBeNull(); // collinear continuation is not a corner
  });
});

