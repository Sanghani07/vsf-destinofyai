import { describe, expect, it } from 'vitest';
import { frameOn, offsetLatLng, planCorners, planToLatLng, type PlanGeo } from '../geo';

const PARUL = { lat: 22.288363, lng: 73.3654738 };
const M_PER_DEG_LAT = 111_320;

// lat/lng → metres east/north of the plan centre.
function toMetres(lat: number, lng: number) {
  return {
    east: (lng - PARUL.lng) * M_PER_DEG_LAT * Math.cos((PARUL.lat * Math.PI) / 180),
    north: (lat - PARUL.lat) * M_PER_DEG_LAT,
  };
}

const plan = (headingDeg: number): PlanGeo => ({ ...PARUL, widthM: 60, heightM: 80, headingDeg });

describe('offsetLatLng', () => {
  it('moves by metres east and north', () => {
    const p = offsetLatLng(PARUL.lat, PARUL.lng, 100, -40);
    const m = toMetres(p.lat, p.lng);
    expect(m.east).toBeCloseTo(100, 6);
    expect(m.north).toBeCloseTo(-40, 6);
  });
});

describe('planToLatLng', () => {
  it('puts the image centre on the plan centre', () => {
    const c = planToLatLng(plan(37), 0.5, 0.5);
    expect(c.lat).toBeCloseTo(PARUL.lat, 9);
    expect(c.lng).toBeCloseTo(PARUL.lng, 9);
  });

  it('north-up plan: top edge is north, right edge is east', () => {
    const top = toMetres(...latLng(planToLatLng(plan(0), 0.5, 0)));
    const right = toMetres(...latLng(planToLatLng(plan(0), 1, 0.5)));
    expect(top.north).toBeCloseTo(40, 6);
    expect(top.east).toBeCloseTo(0, 6);
    expect(right.east).toBeCloseTo(30, 6);
    expect(right.north).toBeCloseTo(0, 6);
  });

  it('plan whose top faces east (90°): top edge is east, right edge is south', () => {
    const top = toMetres(...latLng(planToLatLng(plan(90), 0.5, 0)));
    const right = toMetres(...latLng(planToLatLng(plan(90), 1, 0.5)));
    expect(top.east).toBeCloseTo(40, 6);
    expect(top.north).toBeCloseTo(0, 6);
    expect(right.north).toBeCloseTo(-30, 6);
    expect(right.east).toBeCloseTo(0, 6);
  });
});

describe('planCorners', () => {
  it('keeps the plan size at any rotation', () => {
    for (const heading of [0, 23, 90, 181, 300]) {
      const [tl, tr, br] = planCorners(plan(heading)).map(([lng, lat]) => toMetres(lat, lng));
      expect(Math.hypot(tr!.east - tl!.east, tr!.north - tl!.north)).toBeCloseTo(60, 4);
      expect(Math.hypot(br!.east - tr!.east, br!.north - tr!.north)).toBeCloseTo(80, 4);
    }
  });
});

function latLng(p: { lat: number; lng: number }): [number, number] {
  return [p.lat, p.lng];
}

describe('frameOn', () => {
  it('centres on the points and zooms so they fit', () => {
    // ~111 m north–south × ~103 m east–west box near Vadodara.
    const pts = [{ lat: 22.288, lng: 73.365 }, { lat: 22.289, lng: 73.366 }];
    const { center, zoom } = frameOn(pts, 1000, 600);
    expect(center.lat).toBeCloseTo(22.2885, 6);
    expect(center.lng).toBeCloseTo(73.3655, 6);
    // 111 m × 1.15 margin over 600 px ≈ 0.21 m/px → zoom ≈ 19.4 at this latitude.
    expect(zoom).toBeGreaterThan(19.2);
    expect(zoom).toBeLessThan(19.6);
    // Tilted, north–south is foreshortened: a closer zoom fits.
    expect(frameOn(pts, 1000, 600, 45).zoom).toBeGreaterThan(zoom);
  });
});
