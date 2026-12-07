import { Types } from 'mongoose';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

// Confirms both endpoints belong to the tenant and to the same venue.
// Returns that venueId so the edge record stores it directly.
async function resolveVenueForEndpoints(tenantId, fromId, toId) {
  const [fromLoc, toLoc] = await Promise.all([
    Location.findOne({ _id: fromId, tenantId }).select('venueId').lean(),
    Location.findOne({ _id: toId, tenantId }).select('venueId').lean(),
  ]);
  if (!fromLoc || !toLoc) throw HttpError.notFound('Location not found');
  if (String(fromLoc.venueId) !== String(toLoc.venueId)) {
    throw HttpError.badRequest('Edge endpoints must belong to the same venue');
  }
  return fromLoc.venueId;
}

export async function listEdgesByVenue(tenantId, venueId) {
  const docs = await NavigationEdge.find({
    tenantId: toObjectId(tenantId),
    venueId: toObjectId(venueId),
  }).lean();
  return serializeMany(docs);
}

export async function createEdge(tenantId, input) {
  const tenant = toObjectId(tenantId);
  const fromId = toObjectId(input.fromLocationId);
  const toId = toObjectId(input.toLocationId);

  if (String(fromId) === String(toId)) {
    throw HttpError.badRequest('Edge endpoints must be different locations');
  }

  const venueId = await resolveVenueForEndpoints(tenant, fromId, toId);

  const doc = await NavigationEdge.create({
    tenantId: tenant,
    venueId,
    fromLocationId: fromId,
    toLocationId: toId,
    type: input.type,
    distanceM: input.distanceM,
    direction: input.direction ?? null,
    accessible: input.accessible,
    landmark: input.landmark ?? null,
    bidirectional: input.bidirectional,
  });
  invalidateInstructionCache(tenantId, String(venueId));
  return serialize(doc.toObject());
}

export async function updateEdge(tenantId, id, input) {
  const update = {};
  if (input.type !== undefined) update.type = input.type;
  if (input.distanceM !== undefined) update.distanceM = input.distanceM;
  if (input.direction !== undefined) update.direction = input.direction ?? null;
  if (input.accessible !== undefined) update.accessible = input.accessible;
  if (input.landmark !== undefined) update.landmark = input.landmark ?? null;
  if (input.bidirectional !== undefined) update.bidirectional = input.bidirectional;

  const doc = await NavigationEdge.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!doc) throw HttpError.notFound('Edge not found');
  invalidateInstructionCache(tenantId, String(doc.venueId));
  return serialize(doc);
}

export async function deleteEdge(tenantId, id, actorId) {
  const tenant = toObjectId(tenantId);
  const edgeId = toObjectId(id);
  const existing = await NavigationEdge.findOne({ _id: edgeId, tenantId: tenant })
    .select('venueId')
    .lean();
  if (!existing) throw HttpError.notFound('Edge not found');
  await NavigationEdge.softDeleteById(edgeId, actorId);
  invalidateInstructionCache(tenantId, String(existing.venueId));
}
