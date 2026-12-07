import type { EdgeCreateInput, NavigationEdge } from '@destinofy/shared';
import { api } from '@/lib/api';

export type EdgeUpdateInput = Partial<Omit<EdgeCreateInput, 'fromLocationId' | 'toLocationId'>>;

export const edgesApi = {
  listByVenue: async (venueId: string): Promise<NavigationEdge[]> => {
    const { data } = await api.get<{ edges: NavigationEdge[] }>(
      `/api/edges/by-venue/${venueId}`,
    );
    return data.edges;
  },

  create: async (input: EdgeCreateInput): Promise<NavigationEdge> => {
    const { data } = await api.post<{ edge: NavigationEdge }>('/api/edges', input);
    return data.edge;
  },

  update: async (id: string, input: EdgeUpdateInput): Promise<NavigationEdge> => {
    const { data } = await api.patch<{ edge: NavigationEdge }>(`/api/edges/${id}`, input);
    return data.edge;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/edges/${id}`);
  },
};
