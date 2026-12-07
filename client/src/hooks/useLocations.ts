import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Location, LocationCreateInput, LocationUpdateInput } from '@destinofy/shared';
import { locationsApi, uploadLocationPhoto } from '@/lib/api/locations';

export const locationKeys = {
  all: ['locations'] as const,
  byFloor: (floorId: string) => [...locationKeys.all, 'byFloor', floorId] as const,
  byVenue: (venueId: string) => [...locationKeys.all, 'byVenue', venueId] as const,
};

export function useLocationsByFloor(floorId: string | undefined) {
  return useQuery({
    queryKey: floorId ? locationKeys.byFloor(floorId) : ['locations', 'byFloor', '__none__'],
    queryFn: () => locationsApi.listByFloor(floorId as string),
    enabled: Boolean(floorId),
  });
}

export function useLocationsByVenue(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId ? locationKeys.byVenue(venueId) : ['locations', 'byVenue', '__none__'],
    queryFn: () => locationsApi.listByVenue(venueId as string),
    enabled: Boolean(venueId),
  });
}

/** All mutations invalidate both byFloor and byVenue keys for the affected venue. */
function invalidateVenueAndFloors(qc: ReturnType<typeof useQueryClient>, venueId?: string) {
  qc.invalidateQueries({ queryKey: locationKeys.all });
  if (venueId) qc.invalidateQueries({ queryKey: locationKeys.byVenue(venueId) });
}

export function useCreateLocation(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LocationCreateInput) => locationsApi.create(input),
    onSuccess: () => invalidateVenueAndFloors(qc, venueId),
  });
}

export function useUpdateLocation(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: LocationUpdateInput }) =>
      locationsApi.update(id, input),
    onSuccess: () => invalidateVenueAndFloors(qc, venueId),
  });
}

export function useDeleteLocation(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => locationsApi.remove(id),
    onSuccess: () => invalidateVenueAndFloors(qc, venueId),
  });
}

export function useUploadLocationPhoto(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      location,
      file,
      onProgress,
    }: {
      location: Location;
      file: File;
      onProgress?: (pct: number) => void;
    }) => {
      const photo = await uploadLocationPhoto(location.id, file, onProgress);
      return locationsApi.update(location.id, {
        photos: [...(location.photos ?? []), photo],
      });
    },
    onSuccess: () => invalidateVenueAndFloors(qc, venueId),
  });
}

export function useRemoveLocationPhoto(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ location, publicId }: { location: Location; publicId: string }) =>
      locationsApi.update(location.id, {
        photos: (location.photos ?? []).filter((p) => p.publicId !== publicId),
      }),
    onSuccess: () => invalidateVenueAndFloors(qc, venueId),
  });
}
