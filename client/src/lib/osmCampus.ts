import type { CampusFeature, CampusFeatureKind } from '@destinofy/shared';
import { CAMPUS_KINDS } from './campus';
import { offsetLatLng, toLocalMetres } from './geo';

// Real places around the hospital from OpenStreetMap (free, no key):
// temples, parks, sports grounds, parking, named buildings… turned into
// campus features (kind, centre, size, rotation, height) the admin can
// review before saving. Data © OpenStreetMap contributors (ODbL).

// Public Overpass servers; the main one is tried first, the mirror if it's busy.
const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const METRES_PER_LEVEL = 3.5;

interface OsmWay {
  type: 'way';
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

export async function fetchRealCampus(center: { lat: number; lng: number }, radiusM = 600): Promise<CampusFeature[]> {
  const a = `around:${radiusM},${center.lat},${center.lng}`;
  const query = `[out:json][timeout:25];(
    way(${a})["amenity"="place_of_worship"];
    way(${a})["leisure"~"^(playground|park|garden|pitch|sports_centre|stadium|sports_hall)$"];
    way(${a})["amenity"~"^(parking|hospital|clinic)$"];
    way(${a})["building"]["name"];
    way(${a})["building"]["building:levels"];
  );out tags geom;`;
  const json = await overpass(query);
  return json.elements.map((w) => osmWayToFeature(w)).filter((f): f is CampusFeature => f !== null);
}

// Overpass is a free, shared service: it refuses (429/406/5xx) or times out
// when busy, and allows only a couple of requests at once per user. Retry
// with a pause, then fall back to the mirror.
async function overpass(query: string): Promise<{ elements: OsmWay[] }> {
  let last = '';
  for (const url of OVERPASS_URLS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 4000));
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(35_000) });
        if (!res.ok) {
          last = `status ${res.status}`;
          continue;
        }
        const json = (await res.json()) as { elements?: OsmWay[]; remark?: string };
        // A query that hit the server's limits comes back 200 with a remark.
        if (json.remark && /error|timeout|limit/i.test(json.remark)) {
          last = json.remark;
          continue;
        }
        return { elements: json.elements ?? [] };
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
    }
  }
  throw new Error(`OpenStreetMap is busy right now (${last}) — please try again in a minute.`);
}

/** Classifies an OSM way and fits its outline with a rotated rectangle. */
export function osmWayToFeature(w: OsmWay): CampusFeature | null {
  const pts = w.geometry ?? [];
  if (pts.length < 3) return null;
  const kind = kindOf(w.tags ?? {});
  if (!kind) return null;
  const box = fitRectangle(pts.map((p) => ({ lat: p.lat, lng: p.lon })));
  if (box.widthM < 2 || box.depthM < 2) return null;
  const t = w.tags ?? {};
  return {
    id: `osm_way_${w.id}`, // stable: re-importing updates instead of duplicating
    kind,
    name: (t.name || t['name:en'] || defaultName(kind, t)).slice(0, 80),
    lat: box.lat,
    lng: box.lng,
    widthM: round1(box.widthM),
    depthM: round1(box.depthM),
    heightM: heightOf(kind, t),
    rotationDeg: Math.round(box.rotationDeg) % 360,
    outline: outlineOf(pts),
  };
}

function kindOf(t: Record<string, string>): CampusFeatureKind | null {
  if (t.amenity === 'place_of_worship') return 'temple';
  if (t.amenity === 'hospital' || t.amenity === 'clinic' || t.building === 'hospital') return 'hospital';
  if (t.amenity === 'parking') return 'parking';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'garden';
  if (t.leisure === 'playground' || t.leisure === 'pitch' || t.leisure === 'stadium') return 'playground';
  if (t.leisure === 'sports_centre' || t.leisure === 'sports_hall') return 'building';
  if (t.building) return 'building';
  return null;
}

function defaultName(kind: CampusFeatureKind, t: Record<string, string>) {
  if (kind === 'playground' && t.sport) return `${cap(t.sport.split(';')[0]!)} ground`;
  return CAMPUS_KINDS[kind].label;
}

function heightOf(kind: CampusFeatureKind, t: Record<string, string>) {
  const k = CAMPUS_KINDS[kind];
  if (k.flat) return k.heightM;
  const h = parseFloat(t.height ?? '');
  if (Number.isFinite(h) && h > 0) return round1(Math.min(h, 200));
  const levels = parseFloat(t['building:levels'] ?? '');
  if (Number.isFinite(levels) && levels > 0) return round1(levels * METRES_PER_LEVEL);
  return k.heightM;
}

/**
 * Minimum-area rectangle around a polygon (rotating calipers on the convex
 * hull). Returns its centre, size and rotation in the campus convention:
 * widthM along the rectangle's "right", depthM along its "up", rotationDeg =
 * compass heading of "up" (clockwise from north).
 */
export function fitRectangle(points: Array<{ lat: number; lng: number }>) {
  const origin = points[0]!;
  const local = points.map((p) => {
    const m = toLocalMetres(origin, p.lat, p.lng);
    return { x: m.east, y: m.north };
  });
  const hull = convexHull(local);
  let best = { area: Infinity, theta: 0, minU: 0, maxU: 0, minV: 0, maxV: 0 };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!;
    const b = hull[(i + 1) % hull.length]!;
    const theta = Math.atan2(b.y - a.y, b.x - a.x);
    const [c, s] = [Math.cos(theta), Math.sin(theta)];
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * c + p.y * s; // along the edge
      const v = -p.x * s + p.y * c; // across it
      minU = Math.min(minU, u); maxU = Math.max(maxU, u);
      minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < best.area) best = { area, theta, minU, maxU, minV, maxV };
  }
  const { theta, minU, maxU, minV, maxV } = best;
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  const cu = (minU + maxU) / 2;
  const cv = (minV + maxV) / 2;
  const centre = offsetLatLng(origin.lat, origin.lng, cu * c - cv * s, cu * s + cv * c);
  // "right" points along theta (maths angle from east); "up" is 90° CCW of it.
  const upCompass = 90 - ((theta * 180) / Math.PI + 90);
  return {
    lat: centre.lat,
    lng: centre.lng,
    widthM: maxU - minU,
    depthM: maxV - minV,
    rotationDeg: ((upCompass % 360) + 360) % 360,
  };
}

function convexHull(pts: Array<{ x: number; y: number }>) {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: typeof p = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: typeof p = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** OSM way geometry → [lng, lat] ring (closing point dropped, ≤ 500 points). */
function outlineOf(pts: Array<{ lat: number; lon: number }>): Array<[number, number]> {
  let ring = pts.map((p) => [round7(p.lon), round7(p.lat)] as [number, number]);
  const [a, b] = [ring[0]!, ring[ring.length - 1]!];
  if (ring.length > 3 && a[0] === b[0] && a[1] === b[1]) ring = ring.slice(0, -1);
  if (ring.length > 500) ring = ring.filter((_, i) => i % Math.ceil(ring.length / 500) === 0);
  return ring;
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
const round1 = (n: number) => Math.round(n * 10) / 10;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');
