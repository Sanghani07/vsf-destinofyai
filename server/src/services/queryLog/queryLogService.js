import { Types } from 'mongoose';
import { QueryLog } from '../../models/QueryLog.js';
import { QueryStats } from '../../models/QueryStats.js';
import { Location } from '../../models/Location.js';
import { HttpError } from '../../utils/httpError.js';

// Paginated query-log listing scoped to the current tenant. Supports
// resolved/unresolved filter and a free-text search across the query field.
// Destination location names are stitched in so the admin sees "Cardiology"
// instead of an ObjectId.
export async function listQueryLogs(tenantId, filters) {
  if (!Types.ObjectId.isValid(tenantId)) throw HttpError.badRequest('Invalid tenant id');
  const tenant = new Types.ObjectId(tenantId);

  const match = { tenantId: tenant };
  if (filters.resolved === 'resolved') match.resolved = true;
  else if (filters.resolved === 'unresolved') match.resolved = false;
  if (filters.search) {
    match.query = { $regex: escapeRegex(filters.search), $options: 'i' };
  }

  const skip = (filters.page - 1) * filters.pageSize;

  const [items, total] = await Promise.all([
    QueryLog.find(match).sort({ createdAt: -1 }).skip(skip).limit(filters.pageSize).lean(),
    QueryLog.countDocuments(match),
  ]);

  // Resolve destination location names in one round-trip.
  const destIds = items
    .map((q) => q.destinationLocationId)
    .filter((v) => Boolean(v));
  const locs = destIds.length
    ? await Location.find({ _id: { $in: destIds } }).select('name').lean()
    : [];
  const nameById = new Map(locs.map((l) => [String(l._id), l.name]));

  return {
    items: items.map((q) => ({
      id: String(q._id),
      query: q.query,
      resolved: Boolean(q.resolved),
      ...(q.resolution ? { resolution: q.resolution } : {}),
      ...(q.fromLocationId ? { fromLocationId: String(q.fromLocationId) } : {}),
      ...(q.destinationLocationId
        ? {
            destinationLocationId: String(q.destinationLocationId),
            destinationName: nameById.get(String(q.destinationLocationId)),
          }
        : {}),
      source: q.source,
      language: q.language,
      ...(q.distanceM != null ? { distanceM: q.distanceM } : {}),
      cached: Boolean(q.cached),
      createdAt: q.createdAt.toISOString(),
    })),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
  };
}

export async function getQueryLogStats(tenantId) {
  if (!Types.ObjectId.isValid(tenantId)) throw HttpError.badRequest('Invalid tenant id');
  const tenant = new Types.ObjectId(tenantId);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOf7Days = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  // All-time totals from QueryStats (never purged).
  // Recent breakdown from QueryLogs.
  const [statsDoc, [result]] = await Promise.all([
    QueryStats.aggregate([
      { $match: { tenantId: tenant } },
      {
        $group: {
          _id:             null,
          totalQueries:    { $sum: '$totalQueries' },
          totalResolved:   { $sum: '$totalResolved' },
          totalUnresolved: { $sum: '$totalUnresolved' },
        },
      },
    ]),
    QueryLog.aggregate([
      { $match: { tenantId: tenant } },
      {
        $facet: {
          recent: [
            {
              $group: {
                _id:   null,
                today: { $sum: { $cond: [{ $gte: ['$createdAt', startOfToday] }, 1, 0] } },
                week:  { $sum: { $cond: [{ $gte: ['$createdAt', startOf7Days] }, 1, 0] } },
              },
            },
          ],
          topDestinations: [
            { $match: { destinationLocationId: { $exists: true, $ne: null } } },
            { $group: { _id: '$destinationLocationId', count: { $sum: 1 } } },
            { $sort: { count: -1 } },
            { $limit: 5 },
          ],
          uniqueSessions: [
            { $match: { createdAt: { $gte: startOf7Days }, sessionId: { $exists: true, $ne: null } } },
            { $group: { _id: '$sessionId' } },
            { $count: 'count' },
          ],
          dailyLast7: [
            { $match: { createdAt: { $gte: startOf7Days } } },
            {
              $group: {
                _id:   { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
                count: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]),
  ]);

  const destIds = (result?.topDestinations ?? []).map((d) => d._id).filter(Boolean);
  const locs = destIds.length
    ? await Location.find({ _id: { $in: destIds } }).select('name').lean()
    : [];
  const nameById = new Map(locs.map((l) => [String(l._id), l.name]));

  const s  = statsDoc?.[0] ?? { totalQueries: 0, totalResolved: 0 };
  const r  = result?.recent?.[0] ?? { today: 0, week: 0 };

  return {
    total:                 s.totalQueries,
    today:                 r.today,
    thisWeek:              r.week,
    resolvedRate:          s.totalQueries > 0 ? Math.round((s.totalResolved / s.totalQueries) * 100) : 0,
    uniqueVisitorsLast7Days: result?.uniqueSessions?.[0]?.count ?? 0,
    topDestinations:       (result?.topDestinations ?? []).map((d) => ({
      name:  nameById.get(String(d._id)) ?? 'Unknown',
      count: d.count,
    })),
    dailyLast7: (result?.dailyLast7 ?? []).map((d) => ({ date: d._id, count: d.count })),
  };
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
