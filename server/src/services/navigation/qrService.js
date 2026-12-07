import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { QrCode } from '../../models/QrCode.js';
import { isEventTenantSlug } from '@destinofy/shared';
import { Tenant } from '../../models/Tenant.js';
import { Venue } from '../../models/Venue.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { serialize, serializeMany } from '../../utils/serialize.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

function newCode() {
  // ~12-char URL-safe token. Plenty of entropy for a per-tenant scope.
  return randomBytes(9).toString('base64url');
}

// Public — looks up a QR code regardless of tenant. We DO NOT leak
// `tenantId` to the client; the patient only needs the venue/location.
//
// Returns enough geometry for the patient frontend to render "you are here"
// in one round-trip (location coordinates + the floor's current plan URL).
export async function resolveQr(code) {
  const qr = await QrCode.findOne({ code }).lean();
  if (!qr) throw HttpError.notFound('Unknown QR code');

  const [loc, floor, venue, plan] = await Promise.all([
    Location.findById(qr.locationId).select('name x y').lean(),
    Floor.findById(qr.floorId).select('name order').lean(),
    Venue.findById(qr.venueId).select('name').lean(),
    FloorPlan.findOne({ floorId: qr.floorId, isCurrent: true })
      .select('fileUrl widthMeters heightMeters planUpHeadingDeg geoLat geoLng')
      .lean(),
  ]);
  if (!loc || !floor || !venue) {
    throw HttpError.notFound('QR points at a location that no longer exists');
  }

  const tenant = await Tenant.findById(qr.tenantId).select('slug').lean();

  // Increment scan count async — don't block the response.
  void QrCode.updateOne(
    { _id: qr._id },
    { $inc: { scanCount: 1 }, $set: { lastScannedAt: new Date() } },
  ).catch((err) => logger.warn({ err }, 'failed to bump qr scanCount'));

  return {
    code: qr.code,
    locationId: String(qr.locationId),
    locationName: loc.name,
    locationX: loc.x,
    locationY: loc.y,
    floorId: String(qr.floorId),
    floorName: floor.name,
    floorOrder: floor.order,
    floorPlanUrl: plan?.fileUrl,
    // Real-world size of the WHOLE plan image — locationX/Y are fractions of it.
    ...(plan?.widthMeters != null ? { floorWidthMeters: plan.widthMeters } : {}),
    ...(plan?.heightMeters != null ? { floorHeightMeters: plan.heightMeters } : {}),
    ...(plan?.planUpHeadingDeg != null ? { floorPlanUpHeadingDeg: plan.planUpHeadingDeg } : {}),
    ...(plan?.geoLat != null && plan?.geoLng != null
      ? { floorGeoLat: plan.geoLat, floorGeoLng: plan.geoLng }
      : {}),
    venueId: String(qr.venueId),
    venueName: venue.name,
    // Festival organisations: the scan opens the event home (photos, stalls…).
    ...(isEventTenantSlug(tenant?.slug) ? { eventSlug: tenant.slug } : {}),
  };
}

/* --------------------------- admin (tenant-scoped) ------------------------- */

export async function listQrCodes(tenantId, venueId) {
  const tenant = toObjectId(tenantId);
  const venue = toObjectId(venueId);
  const venueExists = await Venue.exists({ _id: venue, tenantId: tenant });
  if (!venueExists) throw HttpError.notFound('Venue not found');
  const docs = await QrCode.find({ tenantId: tenant, venueId: venue })
    .sort({ createdAt: -1 })
    .lean();
  return serializeMany(docs);
}

export async function createQrCode(tenantId, input) {
  const tenant = toObjectId(tenantId);
  const locationId = toObjectId(input.locationId);
  const loc = await Location.findOne({ _id: locationId, tenantId: tenant }).lean();
  if (!loc) throw HttpError.notFound('Location not found');

  // Try a few times to dodge collision on the unique index.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = newCode();
    try {
      const doc = await QrCode.create({
        tenantId: tenant,
        venueId: loc.venueId,
        floorId: loc.floorId,
        locationId,
        code,
        label: input.label?.trim() || loc.name,
      });
      return serialize(doc.toObject());
    } catch (err) {
      if (err?.code === 11000 && attempt < 2) continue;
      throw err;
    }
  }
  throw HttpError.server('Could not generate a unique QR code');
}

export async function deleteQrCode(tenantId, id, actorId) {
  const qr = await QrCode.findOne({
    _id: toObjectId(id),
    tenantId: toObjectId(tenantId),
  }).select('_id').lean();
  if (!qr) throw HttpError.notFound('QR code not found');
  await QrCode.softDeleteById(qr._id, actorId);
}
