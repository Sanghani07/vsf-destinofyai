import { useMutation, useQuery } from '@tanstack/react-query';
import type { NavigateRequestInput } from '@destinofy/shared';
import { publicNavApi, type FloorGraph, type VectorMap } from '@/lib/api/publicNav';

export function useResolveQr(code: string | undefined) {
  return useQuery({
    queryKey: code ? ['publicNav', 'qr', code] : ['publicNav', 'qr', '__none__'],
    queryFn: () => publicNavApi.resolveQr(code as string),
    enabled: Boolean(code),
    staleTime: 5 * 60 * 1000,
  });
}

export function useVenueWorld(venueId: string | undefined) {
  return useQuery({
    queryKey: ['publicNav', 'world', venueId ?? '__none__'],
    queryFn: () => publicNavApi.world(venueId as string),
    enabled: Boolean(venueId),
    staleTime: 30 * 60 * 1000,
    retry: 1,
  });
}

/** Buildings / grounds / temple inside one placed floor plan (3D plan view). */
export function useFloorWorld(venueId: string | undefined, floorId: string | undefined) {
  return useQuery({
    queryKey: ['publicNav', 'floorWorld', venueId ?? '__none__', floorId ?? '__none__'],
    queryFn: () => publicNavApi.floorWorld(venueId as string, floorId as string),
    enabled: Boolean(venueId && floorId),
    staleTime: 30 * 60 * 1000,
    retry: 1,
  });
}

export function usePublicVenue(venueId: string | undefined) {
  return useQuery({
    queryKey: ['publicNav', 'venue', venueId ?? '__none__'],
    queryFn: () => publicNavApi.venue(venueId as string),
    enabled: Boolean(venueId),
    staleTime: 5 * 60 * 1000,
  });
}

export function useDestinations(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId
      ? ['publicNav', 'destinations', venueId]
      : ['publicNav', 'destinations', '__none__'],
    queryFn: () => publicNavApi.destinations(venueId as string),
    enabled: Boolean(venueId),
    staleTime: 60 * 1000,
  });
}

export function useNavigateMutation() {
  return useMutation({
    mutationFn: (input: NavigateRequestInput) => publicNavApi.navigate(input),
  });
}

export function useFloorGraph(venueId: string | undefined, floorId: string | undefined) {
  return useQuery<FloorGraph>({
    queryKey: ['publicNav', 'floorGraph', venueId, floorId],
    queryFn: () => publicNavApi.floorGraph(venueId as string, floorId as string),
    enabled: Boolean(venueId) && Boolean(floorId),
    staleTime: 10 * 60 * 1000, // graph changes rarely
  });
}

/** Clean vector map of a floor, or null if the hospital hasn't imported one. */
export function useVectorMap(venueId: string | undefined, floorId: string | undefined) {
  return useQuery<VectorMap | null>({
    queryKey: ['publicNav', 'vectorMap', venueId, floorId],
    queryFn: () => publicNavApi.vectorMap(venueId as string, floorId as string),
    enabled: Boolean(venueId) && Boolean(floorId),
    staleTime: 30 * 60 * 1000, // drawings change very rarely
  });
}
