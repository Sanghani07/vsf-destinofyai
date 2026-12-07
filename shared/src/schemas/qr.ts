import { z } from 'zod';

export const qrCreateSchema = z.object({
  locationId: z.string().min(1),
  label: z.string().max(120).trim().optional(),
});
export type QrCreateInput = z.infer<typeof qrCreateSchema>;
