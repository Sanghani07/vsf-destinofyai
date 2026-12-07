import type {
  Venue,
  VenueCreateInput,
  VenueUpdateInput,
} from '@destinofy/shared';
import { api } from '@/lib/api';

export const venuesApi = {
  list: async (): Promise<Venue[]> => {
    const { data } = await api.get<{ venues: Venue[] }>('/api/venues');
    return data.venues;
  },

  get: async (id: string): Promise<Venue> => {
    const { data } = await api.get<{ venue: Venue }>(`/api/venues/${id}`);
    return data.venue;
  },

  create: async (input: VenueCreateInput): Promise<Venue> => {
    const { data } = await api.post<{ venue: Venue }>('/api/venues', input);
    return data.venue;
  },

  update: async (id: string, input: VenueUpdateInput): Promise<Venue> => {
    const { data } = await api.patch<{ venue: Venue }>(`/api/venues/${id}`, input);
    return data.venue;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/venues/${id}`);
  },
};
