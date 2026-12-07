import type { TenantUpdateInput } from '@destinofy/shared';
import { api } from '@/lib/api';

export interface TenantInfo {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const tenantApi = {
  get: async (): Promise<TenantInfo> => {
    const { data } = await api.get<{ tenant: TenantInfo }>('/api/tenant');
    return data.tenant;
  },
  update: async (input: TenantUpdateInput): Promise<TenantInfo> => {
    const { data } = await api.patch<{ tenant: TenantInfo }>('/api/tenant', input);
    return data.tenant;
  },
};
