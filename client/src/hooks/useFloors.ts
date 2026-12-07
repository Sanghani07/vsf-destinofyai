import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FloorCreateInput, FloorUpdateInput } from '@destinofy/shared';
import { floorsApi } from '@/lib/api/floors';

export const floorKeys = {
  all: ['floors'] as const,
  byVenue: (venueId: string) => [...floorKeys.all, 'byVenue', venueId] as const,
};

export function useFloors(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId ? floorKeys.byVenue(venueId) : ['floors', 'byVenue', '__missing__'],
    queryFn: () => floorsApi.listForVenue(venueId as string),
    enabled: Boolean(venueId),
  });
}

export function useCreateFloor(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FloorCreateInput) => floorsApi.create(venueId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: floorKeys.byVenue(venueId) });
    },
  });
}

export function useUpdateFloor(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FloorUpdateInput }) =>
      floorsApi.update(id, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: floorKeys.byVenue(venueId) });
    },
  });
}

export function useDeleteFloor(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => floorsApi.remove(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: floorKeys.byVenue(venueId) });
    },
  });
}
