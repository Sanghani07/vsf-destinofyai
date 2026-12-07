import { Types } from 'mongoose';
import { AuditLog } from '../models/AuditLog.js';
import { logger } from '../utils/logger.js';

// Records an admin action. Failures here MUST NOT block the request,
// so the call is fire-and-forget — we log on failure and move on.
export function recordAudit(req, action, target, metadata) {
  if (!req.auth) return;

  AuditLog.create({
    tenantId: req.auth.tenantId ? new Types.ObjectId(req.auth.tenantId) : null,
    actorId: new Types.ObjectId(req.auth.userId),
    actorRole: req.auth.kind === 'super_admin' ? 'super_admin' : (req.auth.role ?? 'admin'),
    action,
    target,
    ip: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
    metadata,
  }).catch((err) => {
    logger.warn({ err, action, target }, 'failed to write audit log');
  });
}
