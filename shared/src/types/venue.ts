
import type { CampusFeatureKind } from '../schemas/venue.js';

/** A building / temple / playground… around the hospital, drawn in 3D on the map. */
export interface CampusFeature {
  id: string;
  kind: CampusFeatureKind;
  name: string;
  lat: number;
  lng: number;
  widthM: number;
  depthM: number;
  heightM: number;
  rotationDeg: number;
  /** Real footprint [lng, lat]; drawn instead of the rectangle when set. */
  outline?: Array<[number, number]>;
}

export interface Venue {
  id: string;
  tenantId: string;
  name: string;
  address: string;
  entryPoints: string[];
  lat?: number | null;
  lng?: number | null;
  campusFeatures?: CampusFeature[];
  createdAt: string;
}
