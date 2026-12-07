import { api } from '@/lib/api';

export interface TenantStats {
  venueCount: number;
  floorCount: number;
  planCount: number;
  locationCount: number;
  userCount: number;
  qrCount: number;
  queryCount7d: number;
  resolvedRate7d: number;
  lastActivityAt: string | null;
}

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  stats: TenantStats;
}

export interface TenantDetail extends TenantSummary {
  topQueries: { query: string; count: number; resolvedCount: number }[];
  recentQueries: {
    id: string;
    query: string;
    resolved: boolean;
    resolution?: string;
    createdAt: string;
  }[];
  users: {
    id: string;
    email: string;
    name: string;
    role: string;
    lastLoginAt: string | null;
  }[];
}

export interface AuditLogEntry {
  id: string;
  action: string;
  target: string | null;
  /** Resolved human-readable name of the target entity (or null when unknown). */
  targetName?: string | null;
  metadata: unknown;
  ip: string | null;
  actorRole: 'admin' | 'staff' | 'super_admin';
  actor: {
    kind: 'user' | 'super_admin' | 'unknown';
    name: string;
    email?: string;
    role?: string;
    isPrimary?: boolean;
    isDeleted?: boolean;
  };
  createdAt: string;
}

export interface SuperAdminEntry {
  id: string;
  email: string;
  name: string;
  isPrimary: boolean;
  isActive: boolean;
  forcePasswordChange: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CreateSuperAdminResponse {
  admin: {
    id: string;
    email: string;
    name: string;
    isPrimary: false;
    isActive: true;
  };
  tempPassword: string;
}

export interface SuperAdminActivityEntry {
  id: string;
  action: string;
  target: string | null;
  /** Resolved human-readable name of the target entity (or null when unknown). */
  targetName?: string | null;
  tenantId: string | null;
  metadata: unknown;
  ip: string | null;
  actor: {
    name: string;
    email?: string;
    isPrimary?: boolean;
    isDeleted?: boolean;
  };
  createdAt: string;
}

export interface CreateTenantResponse {
  tenant: {
    id: string;
    name: string;
    slug: string;
    isActive: boolean;
    createdAt: string;
  };
  admin: { id: string; email: string; name: string; role: string };
  // One-time temporary password. Never returned again after this call.
  tempPassword: string;
}

export const superAdminApi = {
  listTenants: async (): Promise<TenantSummary[]> => {
    const { data } = await api.get<{ tenants: TenantSummary[] }>('/api/super-admin/tenants');
    return data.tenants;
  },

  getTenant: async (id: string): Promise<TenantDetail> => {
    const { data } = await api.get<{ tenant: TenantDetail }>(
      `/api/super-admin/tenants/${id}`,
    );
    return data.tenant;
  },

  setActive: async (id: string, isActive: boolean): Promise<TenantSummary> => {
    const { data } = await api.patch<{ tenant: TenantSummary }>(
      `/api/super-admin/tenants/${id}/active`,
      { isActive },
    );
    return data.tenant;
  },

  createTenant: async (input: {
    hospitalName: string;
    name: string;
    email: string;
  }): Promise<CreateTenantResponse> => {
    const { data } = await api.post<CreateTenantResponse>(
      '/api/super-admin/tenants',
      input,
    );
    return data;
  },

  listAuditLogs: async (
    tenantId: string,
    opts: { limit?: number; action?: string } = {},
  ): Promise<AuditLogEntry[]> => {
    const { data } = await api.get<{ logs: AuditLogEntry[] }>(
      `/api/super-admin/tenants/${tenantId}/audit-logs`,
      { params: opts },
    );
    return data.logs;
  },

  listAdmins: async (): Promise<SuperAdminEntry[]> => {
    const { data } = await api.get<{ admins: SuperAdminEntry[] }>(
      '/api/super-admin/admins',
    );
    return data.admins;
  },

  createAdmin: async (input: {
    name: string;
    email: string;
  }): Promise<CreateSuperAdminResponse> => {
    const { data } = await api.post<CreateSuperAdminResponse>(
      '/api/super-admin/admins',
      input,
    );
    return data;
  },

  deleteAdmin: async (id: string): Promise<void> => {
    await api.delete(`/api/super-admin/admins/${id}`);
  },

  deleteTenant: async (id: string): Promise<void> => {
    await api.delete(`/api/super-admin/tenants/${id}`);
  },

  listActivity: async (
    opts: { limit?: number; action?: string } = {},
  ): Promise<SuperAdminActivityEntry[]> => {
    const { data } = await api.get<{ logs: SuperAdminActivityEntry[] }>(
      '/api/super-admin/activity',
      { params: opts },
    );
    return data.logs;
  },
};
