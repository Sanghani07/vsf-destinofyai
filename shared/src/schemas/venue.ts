import { z } from 'zod';

export const venueCreateSchema = z.object({
  name: z.string().min(2).max(120).trim(),
  address: z.string().max(500).trim().default(''),
  entryPoints: z.array(z.string().min(1).max(80).trim()).default([]),
  // Building location on Google Maps (outdoor map / satellite / 360° view).
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});
export type VenueCreateInput = z.infer<typeof venueCreateSchema>;

// Things around the hospital drawn as 3D blocks on the map (Campus 3D).
export const campusFeatureKinds = [
  'hospital',
  'building',
  'temple',
  'playground',
  'parking',
  'garden',
  'other',
] as const;
export type CampusFeatureKind = (typeof campusFeatureKinds)[number];

export const campusFeatureSchema = z.object({
  /** Client-generated id, stable across edits. */
  id: z.string().min(1).max(40),
  kind: z.enum(campusFeatureKinds),
  name: z.string().max(80).trim().default(''),
  /** Footprint centre. */
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Footprint size in metres (width east-west, depth north-south before rotation). */
  widthM: z.number().positive().max(2000),
  depthM: z.number().positive().max(2000),
  heightM: z.number().min(0).max(500),
  /** Clockwise rotation from north, degrees. */
  rotationDeg: z.number().min(0).lt(360).default(0),
  /** Real footprint [lng, lat] (e.g. imported from OpenStreetMap). When set it is
   *  drawn instead of the width × depth rectangle. */
  outline: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(3).max(500).optional(),
});
export type CampusFeatureInput = z.infer<typeof campusFeatureSchema>;

export const venueUpdateSchema = venueCreateSchema.partial().extend({
  campusFeatures: z.array(campusFeatureSchema).max(200).optional(),
});
export type VenueUpdateInput = z.infer<typeof venueUpdateSchema>;
