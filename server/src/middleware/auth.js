import { ACCESS_COOKIE } from '../services/auth/cookies.js';
import { isJtiRevoked, verifyAccessToken } from '../services/auth/tokens.js';
import { HttpError } from '../utils/httpError.js';
import { User } from '../models/User.js';
import { SuperAdmin } from '../models/SuperAdmin.js';

// Verifies the access cookie and attaches `req.auth`. Does not enforce role.
// Use `requireAdmin` / `requireSuperAdmin` after this for role gates.
//
// Beyond the JWT signature it re-validates the principal against the DB
// on every request: a soft-deleted or deactivated account, or one whose
// tokenVersion was bumped (password change / tenant suspend), is rejected
// immediately instead of staying alive until the access token expires.
export async function requireAuth(req, _res, next) {
  try {
    const token = req.cookies[ACCESS_COOKIE];
    if (!token) throw HttpError.unauthorized('Not signed in');

    const payload = verifyAccessToken(token);
    if (await isJtiRevoked(payload.jti)) {
      throw HttpError.unauthorized('Session has been revoked');
    }

    const Model = payload.kind === 'super_admin' ? SuperAdmin : User;
    // For users the soft-delete plugin filters out deleted rows, so a
    // soft-deleted admin simply comes back null here.
    const principal = await Model.findById(payload.sub)
      .select('isActive tokenVersion forcePasswordChange')
      .lean();
    if (!principal || principal.isActive === false) {
      throw HttpError.unauthorized('Account is no longer active');
    }
    if ((principal.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      throw HttpError.unauthorized('Session is no longer valid — please sign in again');
    }

    req.auth = {
      userId: payload.sub,
      kind: payload.kind,
      tenantId: payload.tenantId,
      role: payload.role,
      jti: payload.jti,
      // Stashed so blockIfForcedPasswordChange doesn't need its own query.
      forcePasswordChange: !!principal.forcePasswordChange,
    };
    next();
  } catch (err) {
    next(err);
  }
}

// Like requireAuth, but never rejects: attaches `req.auth` when the access
// cookie is valid and carries on without it otherwise. Used by /logout so a
// user with an expired access token can still sign out.
export function optionalAuth(req, res, next) {
  requireAuth(req, res, () => next());
}

export function requireAdmin(req, _res, next) {
  if (!req.auth) return next(HttpError.unauthorized());
  if (req.auth.kind !== 'user') return next(HttpError.forbidden('Admin access required'));
  next();
}

export function requireSuperAdmin(req, _res, next) {
  if (!req.auth) return next(HttpError.unauthorized());
  if (req.auth.kind !== 'super_admin') {
    return next(HttpError.forbidden('Super admin access required'));
  }
  next();
}

// Gate for the few operations only the *primary* super-admin (the one
// seeded with delivery credentials) is allowed to perform — currently
// just removing other super-admins. Runs AFTER requireSuperAdmin so we
// can trust req.auth.kind === 'super_admin'.
export async function requirePrimarySuperAdmin(req, _res, next) {
  try {
    if (!req.auth || req.auth.kind !== 'super_admin') {
      return next(HttpError.forbidden('Super admin access required'));
    }
    const sa = await SuperAdmin.findById(req.auth.userId).select('isPrimary').lean();
    if (!sa?.isPrimary) {
      return next(
        HttpError.forbidden('Only the primary super-admin can perform this action'),
      );
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Blocks every authenticated route except the ones a forced user needs
// to clear the flag (read themselves, change their password, log out).
// Reads the flag stashed on req.auth by requireAuth — no extra query.
// Returns code PASSWORD_CHANGE_REQUIRED so the frontend can redirect.
export function blockIfForcedPasswordChange(req, _res, next) {
  if (req.auth?.forcePasswordChange) {
    return next(
      new HttpError(
        403,
        'PASSWORD_CHANGE_REQUIRED',
        'Please change your password before continuing.',
      ),
    );
  }
  next();
}
