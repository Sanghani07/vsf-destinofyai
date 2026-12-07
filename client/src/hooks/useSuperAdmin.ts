import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdminApi } from '@/lib/api/superAdmin';

export const superAdminKeys = {
  all: ['superAdmin'] as const,
  tenants: () => [...superAdminKeys.all, 'tenants'] as const,
  tenant: (id: string) => [...superAdminKeys.all, 'tenant', id] as const,
  auditLogs: (id: string, action?: string) =>
    [...superAdminKeys.all, 'audit', id, action ?? ''] as const,
  admins: () => [...superAdminKeys.all, 'admins'] as const,
  activity: (action?: string) =>
    [...superAdminKeys.all, 'activity', action ?? ''] as const,
};

export function useTenants() {
  return useQuery({
    queryKey: superAdminKeys.tenants(),
    queryFn: superAdminApi.listTenants,
    refetchInterval: 30_000,
  });
}

export function useTenantDetail(id: string | undefined) {
  return useQuery({
    queryKey: id ? superAdminKeys.tenant(id) : ['superAdmin', 'tenant', '__none__'],
    queryFn: () => superAdminApi.getTenant(id as string),
    enabled: Boolean(id),
  });
}

export function useSetTenantActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      superAdminApi.setActive(id, isActive),
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: superAdminKeys.tenants() });
      qc.invalidateQueries({ queryKey: superAdminKeys.tenant(vars.id) });
    },
  });
}

export function useCreateTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: superAdminApi.createTenant,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: superAdminKeys.tenants() });
    },
  });
}

export function useTenantAuditLogs(tenantId: string | undefined, action?: string) {
  return useQuery({
    queryKey: tenantId
      ? superAdminKeys.auditLogs(tenantId, action)
      : ['superAdmin', 'audit', '__none__'],
    queryFn: () => superAdminApi.listAuditLogs(tenantId as string, { action }),
    enabled: Boolean(tenantId),
  });
}

export function useSuperAdmins() {
  return useQuery({
    queryKey: superAdminKeys.admins(),
    queryFn: superAdminApi.listAdmins,
  });
}

export function useCreateSuperAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: superAdminApi.createAdmin,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: superAdminKeys.admins() });
      qc.invalidateQueries({ queryKey: superAdminKeys.activity() });
    },
  });
}

export function useDeleteTenant() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: superAdminApi.deleteTenant,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: superAdminKeys.tenants() });
    },
  });
}

export function useDeleteSuperAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: superAdminApi.deleteAdmin,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: superAdminKeys.admins() });
      qc.invalidateQueries({ queryKey: superAdminKeys.activity() });
    },
  });
}

// `enabled` defaults to true so existing callers (none today, but
// future inline embeds) work unchanged. Pass `open` from a Dialog to
// skip the query while it's closed.
export function useSuperAdminActivity(action?: string, enabled = true) {
  return useQuery({
    queryKey: superAdminKeys.activity(action),
    queryFn: () => superAdminApi.listActivity({ action }),
    refetchInterval: 60_000,
    enabled,
  });
}
