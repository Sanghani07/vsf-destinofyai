import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TenantUpdateInput } from '@destinofy/shared';
import { tenantApi } from '@/lib/api/tenant';

export const tenantKey = ['tenant'] as const;

export function useTenant() {
  return useQuery({
    queryKey: tenantKey,
    queryFn: () => tenantApi.get(),
  });
}

export function useUpdateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TenantUpdateInput) => tenantApi.update(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: tenantKey }),
  });
}
