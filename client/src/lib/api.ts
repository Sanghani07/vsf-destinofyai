import axios, { type AxiosInstance, type AxiosError } from 'axios';
import { rewriteAssetUrls } from './assetUrl';

const baseURL = import.meta.env.VITE_API_BASE_URL ?? '';

export const api: AxiosInstance = axios.create({
  baseURL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

let refreshing: Promise<void> | null = null;

api.interceptors.response.use(
  (res) => {
    // Locally stored uploads carry http://localhost:4000 URLs; make them load
    // from whatever host the app is opened on (LAN IP, public tunnel).
    res.data = rewriteAssetUrls(res.data);
    return res;
  },
  async (err: AxiosError) => {
    const original = err.config;
    if (!original) throw err;

    const isAuthRoute = (original.url ?? '').includes('/api/auth/');
    const isMe = (original.url ?? '').endsWith('/api/auth/me');
    // Visitor (public) routes have their own sign-in — never an admin refresh.
    const isPublic = (original.url ?? '').includes('/api/public/');
    const status = err.response?.status;

    // Try silent refresh on 401, except for auth routes themselves and the /me probe
    // (an unauthenticated /me should fail without infinite loop).
    if (
      status === 401 &&
      !isAuthRoute &&
      !isPublic &&
      !(original as { _retry?: boolean })._retry
    ) {
      try {
        if (!refreshing) {
          refreshing = api.post('/api/auth/refresh').then(() => undefined);
        }
        await refreshing;
        refreshing = null;

        (original as { _retry?: boolean })._retry = true;
        return api.request(original);
      } catch (refreshErr) {
        refreshing = null;
        // Bubble up — caller (e.g. RouteGuard) handles redirect to login.
        throw refreshErr;
      }
    }

    // For an unauthenticated /me, silently treat as "no user" — the auth
    // store interprets this as logged out without flooding the console.
    if (status === 401 && isMe) {
      throw err;
    }
    throw err;
  },
);

export interface ApiError {
  code: string;
  message: string;
  // HTTP status of the failed response, when there was one.
  status?: number;
  details?: unknown;
}

export function extractApiError(err: unknown): ApiError {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: ApiError } | undefined;
    if (data?.error) return { ...data.error, status: err.response?.status };
    // No response at all: the API server is not running or not reachable.
    // Axios only says "Network Error", which tells the admin nothing.
    if (!err.response) {
      return {
        code: 'NETWORK',
        message: 'Cannot reach the Destinofy server. Make sure it is running (./start-local.sh) and try again.',
      };
    }
    return { code: 'NETWORK', message: err.message, status: err.response.status };
  }
  return { code: 'UNKNOWN', message: 'Unexpected error' };
}
