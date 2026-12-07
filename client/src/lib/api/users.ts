import type { UserCreateInput, UserUpdateInput } from '@destinofy/shared';
import { api } from '@/lib/api';

export interface HospitalUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  isActive: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const usersApi = {
  list: async (): Promise<HospitalUser[]> => {
    const { data } = await api.get<{ users: HospitalUser[] }>('/api/users');
    return data.users;
  },
  create: async (input: UserCreateInput): Promise<HospitalUser> => {
    const { data } = await api.post<{ user: HospitalUser }>('/api/users', input);
    return data.user;
  },
  update: async (id: string, input: UserUpdateInput): Promise<HospitalUser> => {
    const { data } = await api.patch<{ user: HospitalUser }>(`/api/users/${id}`, input);
    return data.user;
  },
  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/users/${id}`);
  },
};
