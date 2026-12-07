import type { ChangePasswordInput } from '@destinofy/shared';
import { api } from '@/lib/api';

export const authApi = {
  changePassword: async (input: ChangePasswordInput): Promise<void> => {
    await api.post('/api/auth/change-password', input);
  },
};
