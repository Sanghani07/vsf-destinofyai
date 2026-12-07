import { HttpError } from '../utils/httpError.js';

// Reads tenancy info from `req.auth` (set by `requireAuth`) and attaches:
//   - req.tenantId      → string  (admin/staff)  OR  undefined (super_admin)
//   - req.isSuperAdmin  → boolean
//
// Controllers MUST use req.tenantId in every Mongoose filter. Super-admin
// controllers must explicitly opt out (e.g. by not filtering on tenantId).
//
// NEVER read tenantId from req.body / req.params — that would let a forged
// payload bypass tenant isolation.
export function injectTenant(req, _res, next) {
  if (!req.auth) {
    next(HttpError.unauthorized('Authentication required before tenant injection'));
    return;
  }

  if (req.auth.kind === 'super_admin') {
    req.isSuperAdmin = true;
    req.tenantId = undefined;
    next();
    return;
  }

  if (!req.auth.tenantId) {
    next(HttpError.unauthorized('Token is missing tenant claim'));
    return;
  }

  req.tenantId = req.auth.tenantId;
  req.isSuperAdmin = false;
  next();
}

// Helper for controllers: returns the tenantId or throws if not set.
export function tenantIdOrThrow(req) {
  if (!req.tenantId) throw HttpError.forbidden('Tenant context required');
  return req.tenantId;
}
