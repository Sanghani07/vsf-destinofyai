// Loads the Google Maps JavaScript API once per page. Needs
// VITE_GOOGLE_MAPS_API_KEY; without it the app uses the free MapLibre map.

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
    __destinofyGmapsReady?: () => void;
    gm_authFailure?: () => void;
  }
}

export const GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
// Optional vector map id (tilt/rotate). Unset = Google's standard map look.
export const GOOGLE_MAP_ID = (import.meta.env.VITE_GOOGLE_MAP_ID as string | undefined)?.trim() || '';

let loading: Promise<any> | null = null;

/** Resolves with `google.maps` (Map + OverlayView ready), or rejects with a readable error. */
export function loadGoogleMaps(): Promise<any> {
  if (!GOOGLE_MAPS_KEY) return Promise.reject(new Error('No Google Maps API key configured'));
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    window.__destinofyGmapsReady = () => {
      window.google.maps
        .importLibrary('maps')
        .then(() => resolve(window.google.maps))
        .catch(reject);
    };
    const script = document.createElement('script');
    script.src =
      `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}` +
      '&v=weekly&loading=async&callback=__destinofyGmapsReady';
    script.async = true;
    script.onerror = () => reject(new Error('Could not load Google Maps — check the internet connection'));
    document.head.appendChild(script);
  }).catch((err) => {
    loading = null; // allow a retry after a failure
    failed = true;
    authListeners.forEach((fn) => fn());
    throw err;
  });
  return loading;
}

const authListeners = new Set<() => void>();
let failed = false;

/** Google refused the key this page load (invalid key, API off, no billing, daily quota used up). */
export function googleMapsFailed(): boolean {
  return failed;
}

/** Google calls window.gm_authFailure when the key is invalid or the API isn't enabled. */
export function onGoogleAuthFailure(cb: () => void): () => void {
  authListeners.add(cb);
  window.gm_authFailure = () => {
    failed = true;
    authListeners.forEach((fn) => fn());
  };
  return () => authListeners.delete(cb);
}
