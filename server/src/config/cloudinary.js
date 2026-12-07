import { createHmac, timingSafeEqual } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env } from './env.js';
import { HttpError } from '../utils/httpError.js';

let configured = false;

function ensureConfigured() {
  if (configured) return;
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw HttpError.server('Cloudinary is not configured on the server');
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

// Generate signed upload params so the browser can upload directly to
// Cloudinary without streaming the file through Express.
//
// Client uses these on a multipart POST to
//   https://api.cloudinary.com/v1_1/<cloud_name>/image/upload
// with fields: file, api_key, timestamp, signature, folder, public_id.
export function buildUploadSignature({ publicId, folder }) {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    // Local storage (no Cloudinary): same shape, with a real server-side
    // signature so only an admin who asked for this upload can use it.
    const timestamp = Math.floor(Date.now() / 1000);
    return {
      cloudName: 'local',
      apiKey: 'local',
      folder,
      publicId,
      timestamp,
      signature: signLocalUpload(publicId, timestamp),
      // Relative: works from whatever host the app is opened on (LAN, tunnel).
      uploadUrl: '/api/floor-plans/local-upload',
    };
  }

  ensureConfigured();
  const timestamp = Math.floor(Date.now() / 1000);

  // The signature must include exactly the upload params we want enforced —
  // public_id and folder. If the client tries to upload to a different folder
  // the signature won't match.
  const signature = cloudinary.utils.api_sign_request(
    { timestamp, folder, public_id: publicId },
    env.CLOUDINARY_API_SECRET,
  );

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    folder,
    publicId,
    timestamp,
    signature,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
  };
}

// ── Local-upload tickets ────────────────────────────────────────────────
// The browser uploads without cookies (same code path as Cloudinary), so
// this server-signed, short-lived ticket is what stops anonymous uploads.
const LOCAL_UPLOAD_TTL_SEC = 15 * 60;

function signLocalUpload(publicId, timestamp) {
  return createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(`local-upload:${publicId}:${timestamp}`)
    .digest('hex');
}

export function verifyLocalUpload(publicId, timestamp, signature) {
  const ts = Number(timestamp);
  if (typeof publicId !== 'string' || typeof signature !== 'string' || !Number.isInteger(ts)) return false;
  const age = Math.floor(Date.now() / 1000) - ts;
  if (age < 0 || age > LOCAL_UPLOAD_TTL_SEC) return false;
  const expected = Buffer.from(signLocalUpload(publicId, ts), 'hex');
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Returns the canonical secure URL for an uploaded asset.
export function buildSecureUrl(publicId) {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    return `${env.PUBLIC_URL}/uploads/${publicId}`;
  }
  ensureConfigured();
  return cloudinary.url(publicId, { secure: true });
}

export { cloudinary };

