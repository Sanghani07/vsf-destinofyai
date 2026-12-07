import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Venue, VenueCreateInput, VenueUpdateInput } from '@destinofy/shared';
import { venuesApi } from '@/lib/api/venues';

export const venueKeys = {
  all: ['venues'] as const,
  list: () => [...venueKeys.all, 'list'] as const,
  detail: (id: string) => [...venueKeys.all, 'detail', id] as const,
};

export function useVenuesList() {
  return useQuery({
    queryKey: venueKeys.list(),
    queryFn: venuesApi.list,
  });
}

export function useVenue(id: string | undefined) {
  return useQuery({
    queryKey: id ? venueKeys.detail(id) : ['venues', 'detail', '__missing__'],
    queryFn: () => venuesApi.get(id as string),
    enabled: Boolean(id),
  });
}

export function useCreateVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: VenueCreateInput) => venuesApi.create(input),
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: venueKeys.list() });
      qc.setQueryData(venueKeys.detail(created.id), created);
    },
  });
}

export function useUpdateVenue(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: VenueUpdateInput) => venuesApi.update(id, input),
    onSuccess: (updated: Venue) => {
      qc.setQueryData(venueKeys.detail(id), updated);
      qc.invalidateQueries({ queryKey: venueKeys.list() });
    },
  });
}

export function useDeleteVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => venuesApi.remove(id),
    onSuccess: (_, id) => {
      qc.removeQueries({ queryKey: venueKeys.detail(id) });
      qc.invalidateQueries({ queryKey: venueKeys.list() });
    },
  });
}
