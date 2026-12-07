import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QrCreateInput } from '@destinofy/shared';
import { qrCodesApi } from '@/lib/api/qrCodes';

export const qrCodeKeys = {
  all: ['qrCodes'] as const,
  byVenue: (venueId: string) => [...qrCodeKeys.all, 'byVenue', venueId] as const,
};

export function useQrCodesByVenue(venueId: string | undefined) {
  return useQuery({
    queryKey: venueId ? qrCodeKeys.byVenue(venueId) : ['qrCodes', 'byVenue', '__none__'],
    queryFn: () => qrCodesApi.listByVenue(venueId as string),
    enabled: Boolean(venueId),
  });
}

export function useCreateQrCode(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: QrCreateInput) => qrCodesApi.create(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qrCodeKeys.byVenue(venueId) }),
  });
}

export function useDeleteQrCode(venueId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => qrCodesApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: qrCodeKeys.byVenue(venueId) }),
  });
}
