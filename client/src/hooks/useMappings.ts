import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DestinationMappingCreateInput,
  DestinationMappingUpdateInput,
  DestinationMappingsBulkCreateInput,
} from '@destinofy/shared';
import { mappingsApi } from '@/lib/api/mappings';

export const mappingKeys = {
  all: ['mappings'] as const,
  byVenue: (venueId: string) => [...mappingKeys.all, 'byVenue', venueId] as const,
};

export function useMappingsByVenue(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId ? mappingKeys.byVenue(venueId) : ['mappings', 'byVenue', '__none__'],
    queryFn: () => mappingsApi.listByVenue(venueId as string),
    enabled: Boolean(venueId),
  });
}

export function useCreateMapping(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DestinationMappingCreateInput) =>
      mappingsApi.create(venueId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: mappingKeys.byVenue(venueId) }),
  });
}

export function useBulkCreateMappings(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: DestinationMappingsBulkCreateInput) =>
      mappingsApi.bulkCreate(venueId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: mappingKeys.byVenue(venueId) }),
  });
}

export function useAutoGenerateMappings(venueId: string) {
  return useMutation({
    mutationFn: () => mappingsApi.autoGenerate(venueId),
  });
}

export function useUpdateMapping(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: DestinationMappingUpdateInput }) =>
      mappingsApi.update(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: mappingKeys.byVenue(venueId) }),
  });
}

export function useDeleteMapping(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => mappingsApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: mappingKeys.byVenue(venueId) }),
  });
}
