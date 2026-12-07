declare const __DEV_LAN_ORIGIN__: string;

const isLocalhost = (host: string) => host === 'localhost' || host === '127.0.0.1';

/**
 * Base address for links and QR codes that visitors open on their own phones.
 *
 *   1. VITE_PUBLIC_APP_URL when set (the real public address of the app).
 *   2. In development with the admin open on "localhost" — which a phone
 *      can't reach — this computer's network address (the `dev:lan` server).
 *   3. Otherwise the address the admin is open on.
 */
export function publicAppOrigin(): string {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL as string | undefined)?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (isLocalhost(window.location.hostname) && __DEV_LAN_ORIGIN__) return __DEV_LAN_ORIGIN__;
  return window.location.origin;
}

/** True when visitor links still point at this computer only. */
export function publicOriginIsLocalOnly(): boolean {
  try {
    return isLocalhost(new URL(publicAppOrigin()).hostname);
  } catch {
    return false;
  }
}

/** True when the link only works for phones on the same Wi-Fi / hotspot. */
export function publicOriginIsLanOnly(): boolean {
  try {
    return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(new URL(publicAppOrigin()).hostname);
  } catch {
    return false;
  }
}
