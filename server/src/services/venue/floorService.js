import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Venue } from '../../models/Venue.js';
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

async function ensureVenueOwned(tenantId, venueId) {
  const exists = await Venue.exists({ _id: venueId, tenantId });
  if (!exists) throw HttpError.notFound('Venue not found');
}

export async function listFloors(tenantId, venueId) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  await ensureVenueOwned(tenant, venue);
  const docs = await Floor.find({ tenantId: tenant, venueId: venue }).sort({ order: 1 }).lean();
  return serializeMany(docs);
}

export async function createFloor(tenantId, venueId, input) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  await ensureVenueOwned(tenant, venue);

  const doc = await Floor.create({
    tenantId: tenant,
    venueId: venue,
    name: input.name,
    order: input.order,
    status: input.status,
  });
  return serialize(doc.toObject());
}

export async function updateFloor(tenantId, id, input) {
  const floor = await Floor.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: input },
    { new: true },
  ).lean();
  if (!floor) throw HttpError.notFound('Floor not found');
  return serialize(floor);
}

export async function deleteFloor(tenantId, id, actorId) {
  const tenant = toObjectId(tenantId);
  const floorId = toObjectId(id);
  const floor = await Floor.findOne({ _id: floorId, tenantId: tenant });
  if (!floor) throw HttpError.notFound('Floor not found');

  const locationIds = (
    await Location.find({ tenantId: tenant, floorId }).select('_id').lean()
  ).map((l) => l._id);

  await Promise.all([
    DestinationMapping.softDeleteMany(
      { tenantId: tenant, locationId: { $in: locationIds } },
      actorId,
    ),
    NavigationEdge.softDeleteMany(
      {
        tenantId: tenant,
        $or: [
          { fromLocationId: { $in: locationIds } },
          { toLocationId: { $in: locationIds } },
        ],
      },
      actorId,
    ),
    Location.softDeleteMany({ tenantId: tenant, floorId }, actorId),
    FloorPlan.softDeleteMany({ tenantId: tenant, floorId }, actorId),
    QrCode.softDeleteMany({ tenantId: tenant, floorId }, actorId),
    Floor.softDeleteById(floorId, actorId),
  ]);
}
