// Locally stored uploads (no Cloudinary) are saved with absolute URLs of the
// API host, e.g. http://localhost:4000/uploads/plan.jpg. Opened from another
// device (a phone on the LAN, a public tunnel), "localhost" is the phone
// itself, and on an https page the http image is blocked as mixed content.
// Those URLs are served through this page's own origin instead — the dev
// server proxies /uploads. Cloudinary and other real hosts are left untouched.
export function assetUrl<T extends string | undefined>(url: T): T {
  if (!url || typeof window === 'undefined') return url;
  try {
    const u = new URL(url);
    const isLocalHost = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (isLocalHost && u.pathname.startsWith('/uploads/') && u.origin !== window.location.origin) {
      return `${u.pathname}${u.search}` as T;
    }
  } catch {
    // relative or malformed — leave as is
  }
  return url;
}

const LOCAL_UPLOAD = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/uploads\//;

/**
 * Applies assetUrl() to every local-upload URL anywhere in an API response
 * (floor plans, photos, nested objects and arrays). Other values are returned
 * unchanged; objects are only copied when something inside them changed.
 */
export function rewriteAssetUrls<T>(data: T): T {
  if (typeof data === 'string') {
    return (LOCAL_UPLOAD.test(data) ? assetUrl(data) : data) as T;
  }
  if (Array.isArray(data)) {
    let changed = false;
    const out = data.map((v) => {
      const r = rewriteAssetUrls(v);
      if (r !== v) changed = true;
      return r;
    });
    return (changed ? out : data) as T;
  }
  if (data && typeof data === 'object' && Object.getPrototypeOf(data) === Object.prototype) {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      const r = rewriteAssetUrls(v);
      if (r !== v) changed = true;
      out[k] = r;
    }
    return (changed ? out : data) as T;
  }
  return data;
}
