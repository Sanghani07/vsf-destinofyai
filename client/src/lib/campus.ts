import type { CampusFeature, CampusFeatureKind } from '@destinofy/shared';
import { planToLatLng } from './geo';
import { MAP_THEME, type CampusKindStyle } from './mapTheme';

// How each kind of campus feature looks and its starting size when added —
// edited in destinofy.map.json → theme.campusKinds.
export type CampusKindInfo = CampusKindStyle;
export const CAMPUS_KINDS: Record<CampusFeatureKind, CampusKindInfo> = MAP_THEME.campusKinds;

/** Patients see labels for these; plain buildings are shown as volumes only
 *  (Google already names most of them) so 60+ real places don't bury the map. */
export const showPatientLabel = (f: CampusFeature) => f.kind !== 'building';

/** Wall colour of a feature: buildings pick a stable colour from the palette. */
export function campusColor(f: CampusFeature): string {
  const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
  const palette = MAP_THEME.buildingPalette;
  if (f.kind !== 'building' || !palette?.length) return k.color;
  let h = 0;
  for (const ch of f.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length]!;
}

export const CAMPUS_KIND_ORDER: CampusFeatureKind[] = ['building', 'temple', 'playground', 'parking', 'garden', 'hospital', 'other'];

export function newCampusFeature(kind: CampusFeatureKind, at: { lat: number; lng: number }): CampusFeature {
  const k = CAMPUS_KINDS[kind];
  return {
    id: `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    kind,
    name: k.label,
    lat: at.lat,
    lng: at.lng,
    widthM: k.widthM,
    depthM: k.depthM,
    heightM: k.heightM,
    rotationDeg: 0,
  };
}

/** Footprint corners as [lng, lat], closed ring (first point repeated). */
export function campusFootprint(f: CampusFeature): Array<[number, number]> {
  if (f.outline && f.outline.length >= 3) return [...f.outline, f.outline[0]!];
  const geo = { lat: f.lat, lng: f.lng, widthM: f.widthM, heightM: f.depthM, headingDeg: f.rotationDeg };
  const ring = ([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const).map(([x, y]) => {
    const p = planToLatLng(geo, x, y);
    return [p.lng, p.lat] as [number, number];
  });
  return ring;
}
