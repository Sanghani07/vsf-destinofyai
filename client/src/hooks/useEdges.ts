import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EdgeCreateInput } from '@destinofy/shared';
import { edgesApi, type EdgeUpdateInput } from '@/lib/api/edges';

export const edgeKeys = {
  all: ['edges'] as const,
  byVenue: (venueId: string) => [...edgeKeys.all, 'byVenue', venueId] as const,
};

export function useEdgesByVenue(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId ? edgeKeys.byVenue(venueId) : ['edges', 'byVenue', '__none__'],
    queryFn: () => edgesApi.listByVenue(venueId as string),
    enabled: Boolean(venueId),
  });
}

export function useCreateEdge(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EdgeCreateInput) => edgesApi.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: edgeKeys.byVenue(venueId) }),
  });
}

export function useUpdateEdge(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: EdgeUpdateInput }) =>
      edgesApi.update(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: edgeKeys.byVenue(venueId) }),
  });
}

export function useDeleteEdge(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => edgesApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: edgeKeys.byVenue(venueId) }),
  });
}
