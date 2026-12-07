import { useQuery } from '@tanstack/react-query';
import type { QueryLogFilterInput } from '@destinofy/shared';
import { queryLogsApi } from '@/lib/api/queryLogs';

export function useQueryLogs(filters: Partial<QueryLogFilterInput>) {
  return useQuery({
    queryKey: ['queryLogs', filters],
    queryFn: () => queryLogsApi.list(filters),
    placeholderData: (prev) => prev,
  });
}

export function useQueryLogStats() {
  return useQuery({
    queryKey: ['queryLogs', 'stats'],
    queryFn: () => queryLogsApi.stats(),
    staleTime: 5 * 60 * 1000, // re-fetch every 5 min — aggregation is heavy
  });
}
