import { describe, expect, it } from 'vitest';
import { fitRectangle, osmWayToFeature } from '../osmCampus';
import { campusFootprint } from '../campus';
import { planToLatLng, toLocalMetres } from '../geo';

const C = { lat: 22.288363, lng: 73.3654738 };

// A w×d rectangle centred on C whose "up" faces `headingDeg`, as lat/lng corners.
function rect(w: number, d: number, headingDeg: number) {
  const geo = { ...C, widthM: w, heightM: d, headingDeg };
  return ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([x, y]) => planToLatLng(geo, x, y));
}

describe('fitRectangle', () => {
  it('recovers the centre and size of a rotated rectangle', () => {
    for (const heading of [0, 17, 45, 120]) {
      const box = fitRectangle(rect(40, 25, heading));
      const off = toLocalMetres(C, box.lat, box.lng);
      expect(Math.hypot(off.east, off.north)).toBeLessThan(0.01);
      const dims = [box.widthM, box.depthM].sort((a, b) => a - b);
      expect(dims[0]).toBeCloseTo(25, 2);
      expect(dims[1]).toBeCloseTo(40, 2);
    }
  });

  it('round-trips: the fitted feature draws the same footprint', () => {
    const corners = rect(30, 18, 33);
    const box = fitRectangle(corners);
    const ring = campusFootprint({ id: 'x', kind: 'building', name: '', heightM: 10, ...box });
    // Every original corner coincides with one of the fitted footprint's corners.
    for (const p of corners) {
      const nearest = Math.min(
        ...ring.map(([lng, lat]) => {
          const m = toLocalMetres(p, lat, lng);
          return Math.hypot(m.east, m.north);
        }),
      );
      expect(nearest).toBeLessThan(0.05);
    }
  });
});

describe('osmWayToFeature', () => {
  const geometry = rect(14, 14, 0).map((p) => ({ lat: p.lat, lon: p.lng }));

  it('turns a place of worship into a temple', () => {
    const f = osmWayToFeature({ type: 'way', id: 42, tags: { amenity: 'place_of_worship', religion: 'hindu', name: 'Temple' }, geometry });
    expect(f).toMatchObject({ id: 'osm_way_42', kind: 'temple', name: 'Temple' });
  });

  it('uses building:levels for the height of a building', () => {
    const f = osmWayToFeature({ type: 'way', id: 7, tags: { building: 'yes', name: 'A - block', 'building:levels': '2' }, geometry });
    expect(f).toMatchObject({ kind: 'building', name: 'A - block', heightM: 7 });
  });

  it('names an unnamed sports pitch after its sport', () => {
    const f = osmWayToFeature({ type: 'way', id: 9, tags: { leisure: 'pitch', sport: 'cricket' }, geometry });
    expect(f).toMatchObject({ kind: 'playground', name: 'Cricket ground' });
  });

  it('skips things that are not campus features', () => {
    expect(osmWayToFeature({ type: 'way', id: 1, tags: { highway: 'service' }, geometry })).toBeNull();
  });
});
