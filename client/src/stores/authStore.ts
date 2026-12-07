import { create } from 'zustand';
import type { AuthMeResponse, AuthUser, SuperAdminUser } from '@destinofy/shared';
import { api, extractApiError } from '@/lib/api';

interface AuthState {
  user: AuthUser | SuperAdminUser | null;
  tenant: AuthMeResponse['tenant'] | null;
  isHydrated: boolean;
  isLoading: boolean;
  error: string | null;
  hydrate: () => Promise<void>;
  // Step 1: verifies password against either User or SuperAdmin and
  // dispatches a 2FA OTP. No session yet.
  // Returns the principal kind when the server signed in without an OTP
  // (SKIP_LOGIN_OTP in dev), or null when step 2 is needed.
  startLogin: (input: { email: string; password: string }) => Promise<'user' | 'super_admin' | null>;
  // Step 2: verify OTP and issue cookies. Returns the principal kind so
  // the caller can redirect accordingly.
  verifyLogin: (input: { email: string; otp: string }) => Promise<'user' | 'super_admin'>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  tenant: null,
  isHydrated: false,
  isLoading: false,
  error: null,

  hydrate: async () => {
    try {
      const { data } = await api.get<AuthMeResponse>('/api/auth/me');
      set({ user: data.user, tenant: data.tenant ?? null, isHydrated: true });
    } catch {
      set({ user: null, tenant: null, isHydrated: true });
    }
  },

  startLogin: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const { data: loginData } = await api.post<{
        requiresOtp: boolean;
        kind?: 'user' | 'super_admin';
      }>('/api/auth/login', input);
      if (loginData.requiresOtp || !loginData.kind) {
        set({ isLoading: false });
        return null;
      }
      const { data } = await api.get<AuthMeResponse>('/api/auth/me');
      set({ user: data.user, tenant: data.tenant ?? null, isLoading: false });
      return loginData.kind;
    } catch (err) {
      const e = extractApiError(err);
      set({ isLoading: false, error: e.message });
      throw err;
    }
  },

  verifyLogin: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const { data: verifyData } = await api.post<{ kind: 'user' | 'super_admin' }>(
        '/api/auth/login/verify',
        input,
      );
      const { data } = await api.get<AuthMeResponse>('/api/auth/me');
      set({ user: data.user, tenant: data.tenant ?? null, isLoading: false });
      return verifyData.kind;
    } catch (err) {
      const e = extractApiError(err);
      set({ isLoading: false, error: e.message });
      throw err;
    }
  },

  logout: async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // even if the server call fails, clear local state
    }
    set({ user: null, tenant: null });
  },
}));

export function isSuperAdmin(
  user: AuthUser | SuperAdminUser | null,
): user is SuperAdminUser {
  return !!user && 'isSuperAdmin' in user;
}
