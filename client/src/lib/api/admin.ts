import { api } from '@/lib/api';

export interface AdminStats {
  venueCount: number;
  floorCount: number;
  planCount: number;
}

export const adminApi = {
  stats: async (): Promise<AdminStats> => {
    const { data } = await api.get<AdminStats>('/api/admin/stats');
    return data;
  },
};
