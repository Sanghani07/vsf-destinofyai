import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';
import { buildUploadSignature } from '../../config/cloudinary.js';
import { env } from '../../config/env.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

async function loadFloorOwned(tenantId, floorId) {
  const floor = await Floor.findOne({ _id: floorId, tenantId }).lean();
  if (!floor) throw HttpError.notFound('Floor not found');
  return floor;
}

export async function listLocationsByFloor(tenantId, floorId) {
  const tenant = toObjectId(tenantId);
  const floor = toObjectId(floorId);
  await loadFloorOwned(tenant, floor);
  const docs = await Location.find({ tenantId: tenant, floorId: floor })
    .sort({ createdAt: 1 })
    .lean();
  return serializeMany(docs);
}

export async function listLocationsByVenue(tenantId, venueId) {
  const docs = await Location.find({
    tenantId: toObjectId(tenantId),
    venueId: toObjectId(venueId),
  })
    .sort({ createdAt: 1 })
    .lean();
  return serializeMany(docs);
}

export async function createLocation(tenantId, input) {
  const tenant = toObjectId(tenantId);
  const floor = await loadFloorOwned(tenant, toObjectId(input.floorId));

  const doc = await Location.create({
    tenantId: tenant,
    venueId: floor.venueId,
    floorId: floor._id,
    floorPlanId: input.floorPlanId ? toObjectId(input.floorPlanId) : null,
    name: input.name,
    type: input.type,
    aliases: input.aliases,
    x: input.x,
    y: input.y,
    connectsToLocationId: input.connectsToLocationId
      ? toObjectId(input.connectsToLocationId)
      : null,
    isAIExtracted: false,
  });
  invalidateInstructionCache(tenantId, String(floor.venueId));
  return serialize(doc.toObject());
}

export async function createLocationPhotoSignature(tenantId, locationId) {
  const tenant = toObjectId(tenantId);
  const loc = await Location.findOne({ _id: toObjectId(locationId), tenantId: tenant })
    .select('photos')
    .lean();
  if (!loc) throw HttpError.notFound('Location not found');
  if ((loc.photos ?? []).length >= 5) throw HttpError.badRequest('Maximum 5 photos per location');

  const folder = `${env.CLOUDINARY_UPLOAD_FOLDER}/${tenantId}/${locationId}/photos`;
  const publicId = `${Date.now()}_${randomBytes(6).toString('hex')}`;
  return { upload: buildUploadSignature({ folder, publicId }) };
}

export async function updateLocation(tenantId, id, input) {
  const update = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.type !== undefined) update.type = input.type;
  if (input.aliases !== undefined) update.aliases = input.aliases;
  if (input.x !== undefined) update.x = input.x;
  if (input.y !== undefined) update.y = input.y;
  if (input.photos !== undefined) update.photos = input.photos;
  if (input.connectsToLocationId !== undefined) {
    update.connectsToLocationId = input.connectsToLocationId
      ? toObjectId(input.connectsToLocationId)
      : null;
  }

  const doc = await Location.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!doc) throw HttpError.notFound('Location not found');
  invalidateInstructionCache(tenantId, String(doc.venueId));
  return serialize(doc);
}

// Soft-deletes a location and every edge / mapping that references it.
// The tenant view loses these immediately; super-admin can still audit them.
export async function deleteLocation(tenantId, id, actorId) {
  const tenant = toObjectId(tenantId);
  const locationId = toObjectId(id);
  const existing = await Location.findOne({ _id: locationId, tenantId }).select('venueId').lean();
  if (!existing) throw HttpError.notFound('Location not found');

  await Promise.all([
    DestinationMapping.softDeleteMany({ tenantId, locationId }, actorId),
    NavigationEdge.softDeleteMany(
      {
        tenantId,
        $or: [{ fromLocationId: locationId }, { toLocationId: locationId }],
      },
      actorId,
    ),
    Location.softDeleteById(locationId, actorId),
  ]);
  invalidateInstructionCache(tenantId, String(existing.venueId));
}
