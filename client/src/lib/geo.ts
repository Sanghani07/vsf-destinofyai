// Small geo helpers for laying a floor plan on a map.

const M_PER_DEG_LAT = 111_320;

/** Moves a lat/lng by metres east/north (fine at building scale). */
export function offsetLatLng(lat: number, lng: number, eastM: number, northM: number) {
  return {
    lat: lat + northM / M_PER_DEG_LAT,
    lng: lng + eastM / (M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180)),
  };
}

/** lat/lng → metres east/north of an anchor point (fine at campus scale). */
export function toLocalMetres(anchor: { lat: number; lng: number }, lat: number, lng: number) {
  return {
    east: (lng - anchor.lng) * M_PER_DEG_LAT * Math.cos((anchor.lat * Math.PI) / 180),
    north: (lat - anchor.lat) * M_PER_DEG_LAT,
  };
}

export interface PlanGeo {
  /** Plan centre. */
  lat: number;
  lng: number;
  /** Real-world size of the whole plan image. */
  widthM: number;
  heightM: number;
  /** Compass heading (° clockwise from north) that "up" on the plan points to. */
  headingDeg: number;
}

/**
 * Plan fraction (x right, y down, 0..1 across the whole image) → lat/lng.
 * The plan's "up" points at headingDeg, so its right points at headingDeg+90.
 */
export function planToLatLng(p: PlanGeo, x: number, y: number) {
  const right = (x - 0.5) * p.widthM;
  const up = (0.5 - y) * p.heightM;
  const h = (p.headingDeg * Math.PI) / 180;
  const east = right * Math.cos(h) + up * Math.sin(h);
  const north = -right * Math.sin(h) + up * Math.cos(h);
  return offsetLatLng(p.lat, p.lng, east, north);
}

/** lat/lng → plan fraction (x right, y down); the inverse of planToLatLng. */
export function latLngToPlan(p: PlanGeo, lat: number, lng: number) {
  const m = toLocalMetres(p, lat, lng);
  const h = (p.headingDeg * Math.PI) / 180;
  const right = m.east * Math.cos(h) - m.north * Math.sin(h);
  const up = m.east * Math.sin(h) + m.north * Math.cos(h);
  return { x: right / p.widthM + 0.5, y: 0.5 - up / p.heightM };
}

/** Image corners as [lng, lat] — top-left, top-right, bottom-right, bottom-left. */
export function planCorners(p: PlanGeo): [[number, number], [number, number], [number, number], [number, number]] {
  const c = (x: number, y: number): [number, number] => {
    const ll = planToLatLng(p, x, y);
    return [ll.lng, ll.lat];
  };
  return [c(0, 0), c(1, 0), c(1, 1), c(0, 1)];
}

/** The drawn building's points (its traced outline when known, else the sheet corners) — for framing the map on it. */
export function planFootprint(p: PlanGeo & { outline?: Array<[number, number]> | null }): Array<{ lat: number; lng: number }> {
  if (p.outline && p.outline.length >= 3) return p.outline.map(([x, y]) => planToLatLng(p, x, y));
  return planCorners(p).map(([lng, lat]) => ({ lat, lng }));
}

/**
 * Camera that frames these points in a widthPx × heightPx map (web-mercator
 * zoom, fractional), allowing for the tilt: north–south is foreshortened, but
 * the near side draws larger in perspective, so a tilted view gets more room.
 */
export function frameOn(points: Array<{ lat: number; lng: number }>, widthPx: number, heightPx: number, tiltDeg = 0, margin = 1.25) {
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const center = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lng: (Math.min(...lngs) + Math.max(...lngs)) / 2 };
  const { east, north } = toLocalMetres({ lat: Math.min(...lats), lng: Math.min(...lngs) }, Math.max(...lats), Math.max(...lngs));
  const ns = Math.max(1, north) * Math.max(0.55, Math.cos((tiltDeg * Math.PI) / 180));
  const mPerPxZ0 = 156543.03392 * Math.cos((center.lat * Math.PI) / 180);
  const room = margin * (1 + Math.max(0, tiltDeg) / 150);
  const mPerPx = Math.max(Math.max(1, east) / Math.max(1, widthPx), ns / Math.max(1, heightPx)) * room;
  return { center, zoom: Math.min(20.5, Math.max(15, Math.log2(mPerPxZ0 / mPerPx))) };
}
