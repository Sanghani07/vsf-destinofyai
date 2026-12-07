import type {
  DestinationMapping,
  DestinationMappingCreateInput,
  DestinationMappingUpdateInput,
  DestinationMappingsBulkCreateInput,
} from '@destinofy/shared';
import { api } from '@/lib/api';

export interface MappingSuggestion {
  locationId: string;
  locationName: string;
  type: string;
  keywords: string[];
}

export const mappingsApi = {
  listByVenue: async (venueId: string): Promise<DestinationMapping[]> => {
    const { data } = await api.get<{ mappings: DestinationMapping[] }>(
      `/api/mappings/by-venue/${venueId}`,
    );
    return data.mappings;
  },

  create: async (
    venueId: string,
    input: DestinationMappingCreateInput,
  ): Promise<DestinationMapping> => {
    const { data } = await api.post<{ mapping: DestinationMapping }>(
      `/api/mappings/by-venue/${venueId}`,
      input,
    );
    return data.mapping;
  },

  bulkCreate: async (
    venueId: string,
    input: DestinationMappingsBulkCreateInput,
  ): Promise<{ created: number; skipped: number }> => {
    const { data } = await api.post<{ created: number; skipped: number }>(
      `/api/mappings/by-venue/${venueId}/bulk`,
      input,
    );
    return data;
  },

  autoGenerate: async (venueId: string): Promise<MappingSuggestion[]> => {
    const { data } = await api.post<{ suggestions: MappingSuggestion[] }>(
      `/api/mappings/by-venue/${venueId}/auto-generate`,
    );
    return data.suggestions;
  },

  update: async (
    id: string,
    input: DestinationMappingUpdateInput,
  ): Promise<DestinationMapping> => {
    const { data } = await api.patch<{ mapping: DestinationMapping }>(
      `/api/mappings/${id}`,
      input,
    );
    return data.mapping;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/mappings/${id}`);
  },
};
