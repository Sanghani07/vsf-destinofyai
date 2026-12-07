import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';

// Visitor sign-in on the festival website: details → code by SMS → a
// visitor token kept on this phone (30 days). Separate from admin logins.

export interface VisitorProfile {
  id: string;
  name: string;
  institute: string;
  phone: string;
  email: string;
  /** Unique visitor ID, shown as a QR code. */
  code: string;
  verifiedAt: string | null;
  /** Proven with an SMS code (false while sign-in has no code step). */
  phoneVerified: boolean;
  /** How they signed in: Google (any account), Parul University Google account, or mobile. */
  authProvider?: 'google' | 'parul' | 'phone';
}

interface Session {
  token: string;
  visitor: VisitorProfile;
}

const base = (slug: string) => `/api/public/events/${slug}/visitor`;
const key = (slug: string) => `dfy-visitor:${slug}`;
export const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

export const visitorApi = {
  /** Whether sign-in asks for an SMS code. */
  config: async (slug: string) =>
    (await api.get<{ otp: boolean; googleClientId: string | null; parulDomain: string }>(`${base(slug)}/config`)).data,
  /** Google sign-in: the access token from Google's popup. parul = only Parul University accounts. */
  google: async (slug: string, body: { accessToken: string; parul: boolean }) =>
    (await api.post<Session>(`${base(slug)}/google`, body)).data,
  /** Sends the code — or, with no SMS service, signs in straight away (token + visitor). */
  requestOtp: async (slug: string, body: { mode?: 'signup' | 'login'; name?: string; institute?: string; phone: string; email: string }) =>
    (await api.post<{ sent: boolean; phone?: string; expiresInMin?: number; signedIn?: boolean; token?: string; visitor?: VisitorProfile }>(`${base(slug)}/otp`, body)).data,
  verify: async (slug: string, body: { phone: string; otp: string }) =>
    (await api.post<Session>(`${base(slug)}/verify`, body)).data,
  me: async (slug: string, token: string) =>
    (await api.get<{ visitor: VisitorProfile }>(`${base(slug)}/me`, { headers: authHeader(token) })).data.visitor,
};

function read(slug: string): Session | null {
  try {
    const raw = localStorage.getItem(key(slug));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/** The signed-in visitor on this phone (checked with the server once on open). */
export function useVisitorSession(slug: string | undefined) {
  const [session, setSession] = useState<Session | null>(() => (slug ? read(slug) : null));
  const [checking, setChecking] = useState(Boolean(slug && session));

  useEffect(() => {
    if (!slug) return;
    const s = read(slug);
    setSession(s);
    if (!s) {
      setChecking(false);
      return;
    }
    let live = true;
    setChecking(true);
    visitorApi
      .me(slug, s.token)
      .then((visitor) => {
        if (!live) return;
        const next = { token: s.token, visitor };
        setSession(next);
        try {
          localStorage.setItem(key(slug), JSON.stringify(next));
        } catch {
          /* private mode */
        }
      })
      .catch((err) => {
        // Expired or removed: sign in again. (No network: keep the saved one.)
        if (live && (err as { response?: { status?: number } })?.response?.status === 401) {
          try {
            localStorage.removeItem(key(slug));
          } catch {
            /* private mode */
          }
          setSession(null);
        }
      })
      .finally(() => live && setChecking(false));
    return () => {
      live = false;
    };
  }, [slug]);

  const signIn = useCallback(
    (s: Session) => {
      if (!slug) return;
      try {
        localStorage.setItem(key(slug), JSON.stringify(s));
      } catch {
        /* private mode: signed in for this visit only */
      }
      setSession(s);
    },
    [slug],
  );
  const signOut = useCallback(() => {
    if (!slug) return;
    try {
      localStorage.removeItem(key(slug));
    } catch {
      /* private mode */
    }
    setSession(null);
  }, [slug]);

  return { session, checking, signIn, signOut };
}
