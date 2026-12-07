import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

export async function registerFloorPlan(tenantId, floorId, input) {
  const tenant = toObjectId(tenantId);
  const floorOid = toObjectId(floorId);
  const floor = await Floor.findOne({ _id: floorOid, tenantId: tenant }).lean();
  if (!floor) throw HttpError.notFound('Floor not found');

  // Bump the previous current plan off "isCurrent" — we keep history but
  // only ever surface the latest one to admins/patients.
  const previous = await FloorPlan.findOne({
    tenantId: tenant,
    floorId: floorOid,
    isCurrent: true,
  })
    .sort({ version: -1 })
    .lean();

  if (previous) {
    await FloorPlan.updateOne({ _id: previous._id }, { $set: { isCurrent: false } });
  }

  const plan = await FloorPlan.create({
    tenantId: tenant,
    venueId: floor.venueId,
    floorId: floorOid,
    fileName: input.fileName,
    fileUrl: input.fileUrl,
    publicId: input.publicId,
    widthMeters: input.widthMeters,
    heightMeters: input.heightMeters,
    version: (previous?.version ?? 0) + 1,
    isCurrent: true,
    aiStatus: 'ready',
  });

  // A new plan (size) changes corridor lengths → cached instructions are stale.
  invalidateInstructionCache(String(tenant), String(floor.venueId));
  return serialize(plan.toObject());
}

export async function getFloorPlan(tenantId, id) {
  const plan = await FloorPlan.findOne({
    _id: toObjectId(id),
    tenantId: toObjectId(tenantId),
  }).lean();
  if (!plan) throw HttpError.notFound('Floor plan not found');
  return serialize(plan);
}

export async function listFloorPlansForFloor(tenantId, floorId) {
  const docs = await FloorPlan.find({
    tenantId: toObjectId(tenantId),
    floorId: toObjectId(floorId),
  })
    .sort({ version: -1 })
    .lean();
  return serializeMany(docs);
}

export async function updateFloorPlanMeta(tenantId, id, input) {
  const update = {};
  if (input.widthMeters !== undefined) update.widthMeters = input.widthMeters;
  if (input.heightMeters !== undefined) update.heightMeters = input.heightMeters;
  if (input.planUpHeadingDeg !== undefined) update.planUpHeadingDeg = input.planUpHeadingDeg;
  if (input.geoLat !== undefined) update.geoLat = input.geoLat;
  if (input.geoLng !== undefined) update.geoLng = input.geoLng;

  const plan = await FloorPlan.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!plan) throw HttpError.notFound('Floor plan not found');
  // Real size changed → corridor lengths ("Walk 26 m") change too.
  if (update.widthMeters !== undefined || update.heightMeters !== undefined) {
    invalidateInstructionCache(String(plan.tenantId), String(plan.venueId));
  }
  return serialize(plan);
}

export async function saveFloorPlanGraph(tenantId, id, graph, approve = false) {
  const update = { navigationGraph: graph };
  if (approve) update.aiStatus = 'approved';

  const plan = await FloorPlan.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!plan) throw HttpError.notFound('Floor plan not found');
  return serialize(plan);
}
