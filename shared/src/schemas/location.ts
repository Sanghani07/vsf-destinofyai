import { z } from 'zod';

export const locationTypes = [
  'Room',
  'Department',
  'Service',
  'Doctor',
  'Entrance',
  'Lift',
  'Stairs',
  'Ramp',
  'Junction',
  'Restroom',
  'Other',
  // Event / campus places (see eventPlaceTypes)
  'Circle',
  'Checkpoint',
  'Block',
  'Ground',
  'Gate',
  'Office',
  'Classroom',
] as const;

/** The only place types offered in event workspaces (e.g. a festival on a campus). */
export const eventPlaceTypes = [
  'Circle',
  'Checkpoint',
  'Block',
  'Ground',
  'Gate',
  'Office',
  'Classroom',
  'Other',
] as const satisfies readonly (typeof locationTypes)[number][];

/** Types a visitor can search for and pick as a destination. */
export const destinationLocationTypes = [
  'Room',
  'Department',
  'Service',
  'Doctor',
  'Restroom',
  'Other',
  'Circle',
  'Checkpoint',
  'Block',
  'Ground',
  'Gate',
  'Office',
  'Classroom',
] as const satisfies readonly (typeof locationTypes)[number][];

/** Organisations that use the event workspace instead of the hospital one. */
export const EVENT_TENANT_SLUGS: readonly string[] = ['vadodara-startup-festival'];
export const isEventTenantSlug = (slug: string | null | undefined): boolean =>
  !!slug && EVENT_TENANT_SLUGS.includes(slug);

export const locationPhotoSchema = z.object({
  publicId: z.string().min(1),
  fileUrl: z.string().url(),
});
export type LocationPhotoInput = z.infer<typeof locationPhotoSchema>;

export const locationCreateSchema = z.object({
  floorId: z.string().min(1),
  floorPlanId: z.string().min(1).optional(),
  name: z.string().min(1).max(120).trim(),
  type: z.enum(locationTypes).default('Room'),
  aliases: z.array(z.string().min(1).max(80).trim()).default([]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  connectsToLocationId: z.string().min(1).optional(),
});
export type LocationCreateInput = z.infer<typeof locationCreateSchema>;

export const locationUpdateSchema = locationCreateSchema.partial().extend({
  photos: z.array(locationPhotoSchema).max(5).optional(),
});
export type LocationUpdateInput = z.infer<typeof locationUpdateSchema>;

export const destinationMappingCreateSchema = z.object({
  keyword: z.string().min(1).max(120).trim(),
  locationId: z.string().min(1),
  type: z.enum(locationTypes).default('Department'),
});
export type DestinationMappingCreateInput = z.infer<typeof destinationMappingCreateSchema>;

export const destinationMappingUpdateSchema = destinationMappingCreateSchema.partial();
export type DestinationMappingUpdateInput = z.infer<typeof destinationMappingUpdateSchema>;

export const destinationMappingsBulkCreateSchema = z.object({
  mappings: z.array(destinationMappingCreateSchema).min(1).max(500),
});
export type DestinationMappingsBulkCreateInput = z.infer<
  typeof destinationMappingsBulkCreateSchema
>;
