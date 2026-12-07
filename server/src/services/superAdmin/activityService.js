import { Types } from 'mongoose';
import { AuditLog } from '../../models/AuditLog.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { HttpError } from '../../utils/httpError.js';
import { resolveTargetNames } from './auditResolver.js';

// Activity log scoped to super-admin actors (across every tenant and
// platform-wide operations like creating a hospital or adding a new
// super-admin). Used by the operator dashboard so any super-admin can
// see "who did what".
export async function listSuperAdminActivity({ limit = 100, action, before } = {}) {
  const filter = { actorRole: 'super_admin' };
  if (action) filter.action = { $regex: action, $options: 'i' };
  if (before) {
    const beforeDate = new Date(before);
    if (Number.isNaN(beforeDate.getTime())) {
      throw HttpError.badRequest('Invalid `before` cursor');
    }
    filter.createdAt = { $lt: beforeDate };
  }

  const logs = await AuditLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 500))
    .lean();

  // Resolve actor names — bypass the soft-delete filter so audit entries
  // for since-removed super-admins still render with a real name.
  const actorIds = [
    ...new Set(logs.map((l) => String(l.actorId))),
  ].map((s) => new Types.ObjectId(s));

  const supers = await SuperAdmin.find({ _id: { $in: actorIds } })
    .select('name email isPrimary isDeleted')
    .setOptions({ withDeleted: true })
    .lean();

  const byId = new Map();
  for (const s of supers) {
    byId.set(String(s._id), {
      name: s.name,
      email: s.email,
      isPrimary: !!s.isPrimary,
      isDeleted: !!s.isDeleted,
    });
  }

  const shaped = logs.map((l) => ({
    id: String(l._id),
    action: l.action,
    target: l.target ?? null,
    tenantId: l.tenantId ? String(l.tenantId) : null,
    metadata: l.metadata ?? null,
    ip: l.ip ?? null,
    actor: byId.get(String(l.actorId)) ?? { name: 'Unknown super-admin' },
    createdAt: l.createdAt.toISOString(),
  }));

  // Add `targetName` so the UI can render "X removed Y" instead of "X / id".
  return resolveTargetNames(shaped);
}
