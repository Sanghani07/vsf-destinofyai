import { z } from 'zod';

export const uploadSignatureRequestSchema = z.object({
  floorId: z.string().min(1),
});
export type UploadSignatureRequest = z.infer<typeof uploadSignatureRequestSchema>;

export const floorPlanRegisterSchema = z.object({
  publicId: z.string().min(1).max(300),
  fileUrl: z.string().url(),
  fileName: z.string().min(1).max(200),
  widthMeters: z.number().positive().optional(),
  heightMeters: z.number().positive().optional(),
});
export type FloorPlanRegisterInput = z.infer<typeof floorPlanRegisterSchema>;

export const updateFloorPlanMetaSchema = z.object({
  widthMeters: z.number().positive().optional(),
  heightMeters: z.number().positive().optional(),
  /** Compass heading "up" on the plan points to; null clears it. */
  planUpHeadingDeg: z.number().min(0).lt(360).nullable().optional(),
  /** Where the plan's centre sits on Google Maps; null clears it. */
  geoLat: z.number().min(-90).max(90).nullable().optional(),
  geoLng: z.number().min(-180).max(180).nullable().optional(),
});
export type UpdateFloorPlanMetaInput = z.infer<typeof updateFloorPlanMetaSchema>;

export const floorPlanGraphSaveSchema = z.object({
  navigationGraph: z.unknown(),
  approve: z.boolean().optional(),
});
export type FloorPlanGraphSaveInput = z.infer<typeof floorPlanGraphSaveSchema>;
