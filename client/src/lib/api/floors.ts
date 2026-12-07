import type {
  Floor,
  FloorCreateInput,
  FloorUpdateInput,
} from '@destinofy/shared';
import { api } from '@/lib/api';

export const floorsApi = {
  listForVenue: async (venueId: string): Promise<Floor[]> => {
    const { data } = await api.get<{ floors: Floor[] }>(`/api/venues/${venueId}/floors`);
    return data.floors;
  },

  create: async (venueId: string, input: FloorCreateInput): Promise<Floor> => {
    const { data } = await api.post<{ floor: Floor }>(
      `/api/venues/${venueId}/floors`,
      input,
    );
    return data.floor;
  },

  update: async (id: string, input: FloorUpdateInput): Promise<Floor> => {
    const { data } = await api.patch<{ floor: Floor }>(`/api/floors/${id}`, input);
    return data.floor;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/floors/${id}`);
  },
};
