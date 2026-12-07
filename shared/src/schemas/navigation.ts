import { z } from 'zod';

export const edgeTypes = ['walk', 'lift', 'stairs', 'ramp'] as const;
export const directionTypes = [
  'straight',
  'left',
  'right',
  'slight-left',
  'slight-right',
  'u-turn',
] as const;

export const edgeCreateSchema = z.object({
  fromLocationId: z.string().min(1),
  toLocationId: z.string().min(1),
  type: z.enum(edgeTypes).default('walk'),
  distanceM: z.number().nonnegative(),
  direction: z.enum(directionTypes).optional(),
  accessible: z.boolean().default(true),
  landmark: z.string().max(120).trim().optional(),
  bidirectional: z.boolean().default(true),
});
export type EdgeCreateInput = z.infer<typeof edgeCreateSchema>;

export const navigateRequestSchema = z.object({
  /** Location id from the QR scan (where the patient currently is). */
  fromLocationId: z.string().min(1),
  /** Free-text query: "cardiology", "Dr. Mehta", "मुझे X-Ray चाहिए" */
  query: z.string().min(1).max(400),
  language: z.string().min(2).max(10).default('en'),
  /** Apply accessibility filter (no stairs). */
  accessible: z.boolean().default(false),
  /** Anonymous visitor session id, stored on the query log for analytics. */
  sessionId: z.string().max(64).optional(),
});
export type NavigateRequestInput = z.infer<typeof navigateRequestSchema>;
