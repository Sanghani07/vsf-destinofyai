import { Types } from 'mongoose';
import { Venue } from '../../models/Venue.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { QrCode } from '../../models/QrCode.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

export async function listVenues(tenantId) {
  const docs = await Venue.find({ tenantId: toObjectId(tenantId) }).sort({ createdAt: -1 }).lean();
  return serializeMany(docs);
}

export async function getVenue(tenantId, id) {
  const venue = await Venue.findOne({
    _id: toObjectId(id),
    tenantId: toObjectId(tenantId),
  }).lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  return serialize(venue);
}

export async function createVenue(tenantId, input) {
  const doc = await Venue.create({
    tenantId: toObjectId(tenantId),
    name: input.name,
    address: input.address,
    entryPoints: input.entryPoints,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
  });
  return serialize(doc.toObject());
}

export async function updateVenue(tenantId, id, input) {
  const venue = await Venue.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: input },
    { new: true },
  ).lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  return serialize(venue);
}

// Cascade soft-deletes a venue and every dependent record. Nothing is
// physically removed — rows are flagged isDeleted:true with the actor
// and timestamp, so super-admin can audit who removed what later.
// NEW MODELS MUST BE ADDED HERE so cascades stay complete.
export async function deleteVenue(tenantId, id, actorId) {
  const venueId = toObjectId(id);
  const tenant = toObjectId(tenantId);

  const venue = await Venue.findOne({ _id: venueId, tenantId: tenant });
  if (!venue) throw HttpError.notFound('Venue not found');

  const scope = { tenantId: tenant, venueId };
  await Promise.all([
    DestinationMapping.softDeleteMany(scope, actorId),
    NavigationEdge.softDeleteMany(scope, actorId),
    Location.softDeleteMany(scope, actorId),
    FloorPlan.softDeleteMany(scope, actorId),
    Floor.softDeleteMany(scope, actorId),
    QrCode.softDeleteMany(scope, actorId),
    Venue.softDeleteById(venueId, actorId),
  ]);
}
