import type { QueryLogFilterInput, QueryLogListResponse } from '@destinofy/shared';
import { api } from '@/lib/api';

export interface QueryLogStats {
  total: number;
  today: number;
  thisWeek: number;
  resolvedRate: number;
  uniqueVisitorsLast7Days: number;
  topDestinations: { name: string; count: number }[];
  dailyLast7: { date: string; count: number }[];
}

export const queryLogsApi = {
  list: async (filters: Partial<QueryLogFilterInput>): Promise<QueryLogListResponse> => {
    const { data } = await api.get<QueryLogListResponse>('/api/query-logs', { params: filters });
    return data;
  },

  stats: async (): Promise<QueryLogStats> => {
    const { data } = await api.get<QueryLogStats>('/api/query-logs/stats');
    return data;
  },
};
