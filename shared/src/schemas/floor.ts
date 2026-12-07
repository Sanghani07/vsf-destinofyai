import { z } from 'zod';

export const floorCreateSchema = z.object({
  name: z.string().min(1).max(80).trim(),
  order: z.number().int(),
  status: z.enum(['active', 'archived']).default('active'),
  mapStyle: z.enum(['color', 'dark']).default('dark'),
});
export type FloorCreateInput = z.infer<typeof floorCreateSchema>;

export const floorUpdateSchema = floorCreateSchema.partial();
export type FloorUpdateInput = z.infer<typeof floorUpdateSchema>;
