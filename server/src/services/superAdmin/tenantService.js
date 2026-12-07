import { Types } from 'mongoose';
import { randomBytes } from 'node:crypto';
import { Tenant } from '../../models/Tenant.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { Venue } from '../../models/Venue.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { QueryLog } from '../../models/QueryLog.js';
import { QueryStats } from '../../models/QueryStats.js';
import { QrCode } from '../../models/QrCode.js';
import { InstructionCache } from '../../models/InstructionCache.js';
import { AuditLog } from '../../models/AuditLog.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize } from '../../utils/serialize.js';
import { registerAdmin } from '../auth/authService.js';
import { resolveTargetNames } from './auditResolver.js';

function countMap(rows) {
  const m = new Map();
  for (const r of rows) m.set(String(r._id), r.count);
  return m;
}

const SEVEN_DAYS_AGO = () => new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

export async function listTenantsWithStats() {
  const since = SEVEN_DAYS_AGO();

  // One Promise.all so all aggregations run in parallel — totally bounded
  // and predictable since super-admin is a low-frequency call.
  const [
    tenants,
    venues,
    floors,
    plans,
    locations,
    users,
    qrs,
    queries7d,
    queriesResolved7d,
    lastQueryAt,
    lastLoginAt,
  ] = await Promise.all([
    Tenant.find().sort({ createdAt: -1 }).lean(),
    Venue.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    Floor.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    FloorPlan.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    Location.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    User.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    QrCode.aggregate([{ $group: { _id: '$tenantId', count: { $sum: 1 } } }]),
    QueryLog.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    QueryLog.aggregate([
      { $match: { createdAt: { $gte: since }, resolved: true } },
      { $group: { _id: '$tenantId', count: { $sum: 1 } } },
    ]),
    QueryLog.aggregate([{ $group: { _id: '$tenantId', at: { $max: '$createdAt' } } }]),
    User.aggregate([{ $group: { _id: '$tenantId', at: { $max: '$lastLoginAt' } } }]),
  ]);

  const venueByT = countMap(venues);
  const floorByT = countMap(floors);
  const planByT = countMap(plans);
  const locationByT = countMap(locations);
  const userByT = countMap(users);
  const qrByT = countMap(qrs);
  const q7dByT = countMap(queries7d);
  const qResolvedByT = countMap(queriesResolved7d);

  const lastQueryByT = new Map();
  for (const r of lastQueryAt) lastQueryByT.set(String(r._id), r.at ?? null);
  const lastLoginByT = new Map();
  for (const r of lastLoginAt) lastLoginByT.set(String(r._id), r.at ?? null);

  return tenants.map((t) => {
    const id = String(t._id);
    const total7d = q7dByT.get(id) ?? 0;
    const resolved7d = qResolvedByT.get(id) ?? 0;
    const lastQ = lastQueryByT.get(id) ?? null;
    const lastL = lastLoginByT.get(id) ?? null;
    const lastAct = pickLatest(lastQ, lastL, t.createdAt);

    return {
      id,
      name: t.name,
      slug: t.slug,
      isActive: t.isActive,
      createdAt: t.createdAt.toISOString(),
      stats: {
        venueCount: venueByT.get(id) ?? 0,
        floorCount: floorByT.get(id) ?? 0,
        planCount: planByT.get(id) ?? 0,
        locationCount: locationByT.get(id) ?? 0,
        userCount: userByT.get(id) ?? 0,
        qrCount: qrByT.get(id) ?? 0,
        queryCount7d: total7d,
        resolvedRate7d: total7d > 0 ? resolved7d / total7d : 0,
        lastActivityAt: lastAct ? lastAct.toISOString() : null,
      },
    };
  });
}

function pickLatest(...dates) {
  let latest = null;
  for (const d of dates) {
    if (!d) continue;
    if (!latest || d > latest) latest = d;
  }
  return latest;
}

export async function getTenantDetail(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid tenant id');
  const tenantId = new Types.ObjectId(id);
  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) throw HttpError.notFound('Tenant not found');

  // Reuse the list aggregation for stats consistency, then filter to one tenant.
  const all = await listTenantsWithStats();
  const summary = all.find((t) => t.id === id);
  if (!summary) throw HttpError.notFound('Tenant not found');

  const since30 = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [topQueries, recentQueries, users] = await Promise.all([
    QueryLog.aggregate([
      { $match: { tenantId, createdAt: { $gte: since30 } } },
      {
        $group: {
          _id: { $toLower: '$query' },
          count: { $sum: 1 },
          resolvedCount: { $sum: { $cond: ['$resolved', 1, 0] } },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    QueryLog.find({ tenantId }).sort({ createdAt: -1 }).limit(20).lean(),
    User.find({ tenantId }).sort({ createdAt: 1 }).lean(),
  ]);

  return {
    ...summary,
    topQueries: topQueries.map((q) => ({
      query: q._id,
      count: q.count,
      resolvedCount: q.resolvedCount,
    })),
    recentQueries: recentQueries.map((q) => ({
      id: String(q._id),
      query: q.query,
      resolved: Boolean(q.resolved),
      ...(q.resolution ? { resolution: q.resolution } : {}),
      createdAt: q.createdAt.toISOString(),
    })),
    users: users.map((u) => ({
      id: String(u._id),
      email: u.email,
      name: u.name,
      role: u.role,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    })),
  };
}

// Generates a temp password that satisfies the password rule
// (>=8 chars, upper + lower + digit). Crypto-grade randomness.
function generateTempPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I, O
  const lower = 'abcdefghjkmnpqrstuvwxyz'; // no i, l, o
  const digit = '23456789'; // no 0, 1
  const all = upper + lower + digit;

  const buf = randomBytes(16);
  const pick = (alphabet, byte) => alphabet[byte % alphabet.length];

  // Guarantee at least one of each class, then fill the rest.
  const required = [pick(upper, buf[0]), pick(lower, buf[1]), pick(digit, buf[2])];
  const rest = [];
  for (let i = 3; i < 16; i += 1) rest.push(pick(all, buf[i]));

  const chars = [...required, ...rest];

  // Fisher-Yates shuffle keyed off a fresh byte stream so the required
  // chars don't always land at the front.
  const shuffleBytes = randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffleBytes[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

// Super-admin onboarding flow: create the tenant + first admin user
// with a one-time temp password. The password is returned to the
// super-admin in the HTTP response — it never appears again anywhere.
// The new admin is flagged forcePasswordChange:true so they MUST rotate
// it before doing anything else in the app.
export async function createTenantWithAdmin({ hospitalName, email, name }) {
  // Reject if the email is already used as a hospital admin OR a super-
  // admin. Keeping emails disjoint across the two collections lets the
  // unified /login endpoint dispatch unambiguously by email lookup.
  const [userClash, saClash] = await Promise.all([
    User.findOne({ email }).select('_id').lean(),
    SuperAdmin.findOne({ email }).select('_id').lean(),
  ]);
  if (userClash || saClash) {
    throw HttpError.conflict('An account with this email already exists');
  }

  const tempPassword = generateTempPassword();

  const { tenantId, userId } = await registerAdmin({
    hospitalName,
    name,
    email,
    password: tempPassword,
  });

  await User.updateOne({ _id: userId }, { $set: { forcePasswordChange: true } });

  const tenant = await Tenant.findById(tenantId).lean();
  return {
    tenant: {
      id: String(tenant._id),
      name: tenant.name,
      slug: tenant.slug,
      isActive: tenant.isActive,
      createdAt: tenant.createdAt.toISOString(),
    },
    admin: {
      id: String(userId),
      email,
      name,
      role: 'admin',
    },
    tempPassword,
  };
}

// Activity log for a single tenant — every create/update/delete the
// tenant's admins (or super-admin acting on the tenant) have done.
// Optional `action` substring filter narrows the list.
export async function listTenantAuditLogs(id, { limit = 100, action, before } = {}) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid tenant id');
  const tenantId = new Types.ObjectId(id);

  const filter = { tenantId };
  if (action) filter.action = { $regex: action, $options: 'i' };
  if (before) {
    const beforeDate = new Date(before);
    if (!Number.isNaN(beforeDate.getTime())) filter.createdAt = { $lt: beforeDate };
  }

  // Lookup the actors in one round-trip so we can render names instead of ObjectIds.
  // Some actors may be super-admins acting on the tenant, others are tenant users.
  const logs = await AuditLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 500))
    .lean();

  const actorIds = [...new Set(logs.map((l) => String(l.actorId)))].map(
    (s) => new Types.ObjectId(s),
  );
  // The User model has a default soft-delete filter, but we want trashed users
  // too for actor display — use withDeleted.
  const [users, supers] = await Promise.all([
    User.find({ _id: { $in: actorIds } })
      .select('name email role isDeleted')
      .setOptions({ withDeleted: true })
      .lean(),
    // SuperAdmin now has the soft-delete plugin too — use withDeleted so
    // an entry by a since-removed operator still surfaces with their name.
    (await import('../../models/SuperAdmin.js')).SuperAdmin.find({ _id: { $in: actorIds } })
      .select('name email isDeleted isPrimary')
      .setOptions({ withDeleted: true })
      .lean(),
  ]);
  const byId = new Map();
  for (const u of users) {
    byId.set(String(u._id), {
      kind: 'user',
      name: u.name,
      email: u.email,
      role: u.role,
      isDeleted: !!u.isDeleted,
    });
  }
  for (const s of supers) {
    byId.set(String(s._id), {
      kind: 'super_admin',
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
    metadata: l.metadata ?? null,
    ip: l.ip ?? null,
    actorRole: l.actorRole,
    actor: byId.get(String(l.actorId)) ?? { kind: 'unknown', name: 'Unknown actor' },
    createdAt: l.createdAt.toISOString(),
  }));

  // Resolve each log's target id into a human name so the UI can render
  // "X created venue Y" instead of "X / objectid".
  return resolveTargetNames(shaped);
}

export async function deleteTenantPermanently(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid tenant id');
  const tenantId = new Types.ObjectId(id);

  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) throw HttpError.notFound('Tenant not found');

  if (tenant.isActive) {
    throw HttpError.conflict('Hospital must be suspended before it can be permanently deleted');
  }

  // Hard-delete all tenant data in parallel, then remove the tenant itself.
  await Promise.all([
    InstructionCache.deleteMany({ tenantId }),
    QueryLog.deleteMany({ tenantId }),
    QueryStats.deleteMany({ tenantId }),
    AuditLog.deleteMany({ tenantId }),
    QrCode.deleteMany({ tenantId }),
    NavigationEdge.deleteMany({ tenantId }),
    DestinationMapping.deleteMany({ tenantId }),
    Location.deleteMany({ tenantId }),
    FloorPlan.deleteMany({ tenantId }),
    Floor.deleteMany({ tenantId }),
    Venue.deleteMany({ tenantId }),
    User.deleteMany({ tenantId }),
  ]);

  await Tenant.findByIdAndDelete(tenantId);
}

export async function setTenantActive(id, isActive) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid tenant id');
  const tenantId = new Types.ObjectId(id);
  const tenant = await Tenant.findOneAndUpdate(
    { _id: tenantId },
    { $set: { isActive } },
    { new: true },
  ).lean();
  if (!tenant) throw HttpError.notFound('Tenant not found');

  if (!isActive) {
    // Suspend: cut every one of this tenant's admins off immediately by
    // bumping their tokenVersion — requireAuth then rejects their live
    // tokens on the next request instead of waiting for token expiry.
    await User.updateMany({ tenantId }, { $inc: { tokenVersion: 1 } });
    // Clear the navigation cache so reactivating later doesn't serve stale data.
    void InstructionCache.deleteMany({ tenantId }).catch(() => undefined);
  }
  return serialize(tenant);
}
