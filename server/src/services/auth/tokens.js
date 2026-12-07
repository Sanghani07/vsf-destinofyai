import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { env } from '../../config/env.js';
import { JwtBlacklist } from '../../models/JwtBlacklist.js';
import { HttpError } from '../../utils/httpError.js';

const ACCESS_TTL_SEC = env.JWT_ACCESS_TTL_MIN * 60;
const REFRESH_TTL_SEC = env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60;

// JWT revocation list, backed by Mongo with a TTL index — entries
// auto-purge once expiresAt passes.
export async function isJtiRevoked(jti) {
  const found = await JwtBlacklist.exists({ jti });
  return Boolean(found);
}

export async function revokeJti(jti, ttlSec) {
  const expiresAt = new Date(Date.now() + Math.max(60, ttlSec) * 1000);
  await JwtBlacklist.updateOne({ jti }, { $set: { jti, expiresAt } }, { upsert: true });
}

// subject is one of:
//   { kind: 'user', userId, tenantId, role, tokenVersion }
//   { kind: 'super_admin', userId, tokenVersion }
// `tv` (token version) is embedded so requireAuth can reject a token
// the moment the principal's tokenVersion is bumped server-side.
export function signAccessToken(subject) {
  const jti = randomUUID();
  const tv = subject.tokenVersion ?? 0;
  const payload =
    subject.kind === 'user'
      ? { sub: subject.userId, jti, tv, kind: 'user', tenantId: subject.tenantId, role: subject.role }
      : { sub: subject.userId, jti, tv, kind: 'super_admin' };

  const token = jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: ACCESS_TTL_SEC });
  return { token, jti };
}

export function signRefreshToken(subject) {
  const jti = randomUUID();
  const payload = { sub: subject.userId, jti, kind: subject.kind, tv: subject.tokenVersion ?? 0 };
  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, { expiresIn: REFRESH_TTL_SEC });
  return { token, jti };
}

export function verifyAccessToken(token) {
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET);
  } catch {
    throw HttpError.unauthorized('Invalid or expired access token');
  }
}

export function verifyRefreshToken(token) {
  try {
    return jwt.verify(token, env.JWT_REFRESH_SECRET);
  } catch {
    throw HttpError.unauthorized('Invalid or expired refresh token');
  }
}

export const tokenTtl = {
  accessSec: ACCESS_TTL_SEC,
  refreshSec: REFRESH_TTL_SEC,
};
