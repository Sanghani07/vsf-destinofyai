import { Types } from 'mongoose';
import { Location } from '../../models/Location.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { Venue } from '../../models/Venue.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

async function ensureVenueOwned(tenant, venueId) {
  const exists = await Venue.exists({ _id: venueId, tenantId: tenant });
  if (!exists) throw HttpError.notFound('Venue not found');
}

async function ensureLocationInVenue(tenant, venueId, locationId) {
  const loc = await Location.findOne({ _id: locationId, tenantId: tenant, venueId })
    .select('_id')
    .lean();
  if (!loc) throw HttpError.notFound('Location not found in this venue');
}

export async function listMappingsByVenue(tenantId, venueId) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  await ensureVenueOwned(tenant, venue);
  const docs = await DestinationMapping.find({ tenantId: tenant, venueId: venue })
    .sort({ keyword: 1 })
    .lean();
  return serializeMany(docs);
}

export async function createMapping(tenantId, venueId, input) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  await ensureVenueOwned(tenant, venue);
  const locationId = toObjectId(input.locationId);
  await ensureLocationInVenue(tenant, venue, locationId);

  const doc = await DestinationMapping.create({
    tenantId: tenant,
    venueId: venue,
    keyword: input.keyword,
    locationId,
    type: input.type,
  });
  return serialize(doc.toObject());
}

// Bulk create — used by the admin UI after AI auto-mapping suggestions are
// reviewed and approved. Skips duplicates (per the unique compound index)
// and returns counts so the UI can show "47 added, 3 skipped".
export async function bulkCreateMappings(tenantId, venueId, input) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  await ensureVenueOwned(tenant, venue);

  // Verify every locationId belongs to the venue in a single round-trip.
  const locationIds = [...new Set(input.mappings.map((m) => m.locationId))];
  const validIds = new Set(
    (
      await Location.find({
        _id: { $in: locationIds.map(toObjectId) },
        tenantId: tenant,
        venueId: venue,
      })
        .select('_id')
        .lean()
    ).map((l) => String(l._id)),
  );
  const filtered = input.mappings.filter((m) => validIds.has(m.locationId));

  if (filtered.length === 0) {
    return { created: 0, skipped: input.mappings.length };
  }

  const docs = filtered.map((m) => ({
    tenantId: tenant,
    venueId: venue,
    keyword: m.keyword,
    locationId: toObjectId(m.locationId),
    type: m.type,
  }));

  const result = await DestinationMapping.insertMany(docs, { ordered: false }).catch((err) => {
    // Duplicate keyword errors are expected — return what was actually inserted.
    return { length: err.insertedDocs?.length ?? 0 };
  });
  const created = Array.isArray(result) ? result.length : result.length;
  return { created, skipped: input.mappings.length - created };
}

export async function updateMapping(tenantId, id, input) {
  const update = {};
  if (input.keyword !== undefined) update.keyword = input.keyword;
  if (input.type !== undefined) update.type = input.type;
  if (input.locationId !== undefined) {
    update.locationId = toObjectId(input.locationId);
  }

  const doc = await DestinationMapping.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!doc) throw HttpError.notFound('Mapping not found');
  return serialize(doc);
}

export async function deleteMapping(tenantId, id, actorId) {
  const mapping = await DestinationMapping.findOne({
    _id: toObjectId(id),
    tenantId: toObjectId(tenantId),
  }).select('_id').lean();
  if (!mapping) throw HttpError.notFound('Mapping not found');
  await DestinationMapping.softDeleteById(mapping._id, actorId);
}
