import { z } from 'zod';

export const queryLogFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  resolved: z.enum(['all', 'resolved', 'unresolved']).default('all'),
  search: z.string().max(120).optional(),
});
export type QueryLogFilterInput = z.infer<typeof queryLogFilterSchema>;

export interface QueryLogListItem {
  id: string;
  query: string;
  resolved: boolean;
  resolution?: string;
  fromLocationId?: string;
  destinationLocationId?: string;
  destinationName?: string;
  source: string;
  language: string;
  distanceM?: number;
  cached?: boolean;
  createdAt: string;
}

export interface QueryLogListResponse {
  items: QueryLogListItem[];
  total: number;
  page: number;
  pageSize: number;
}
