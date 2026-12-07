import { Types } from 'mongoose';
import { Tenant } from '../../models/Tenant.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize } from '../../utils/serialize.js';

export async function getMyTenant(tenantId) {
  if (!Types.ObjectId.isValid(tenantId)) throw HttpError.badRequest('Invalid tenant id');
  const doc = await Tenant.findById(tenantId).lean();
  if (!doc) throw HttpError.notFound('Tenant not found');
  return serialize(doc);
}

export async function updateMyTenant(tenantId, input) {
  if (!Types.ObjectId.isValid(tenantId)) throw HttpError.badRequest('Invalid tenant id');

  const update = {};
  if (input.name !== undefined) update.name = input.name;

  const doc = await Tenant.findOneAndUpdate(
    { _id: new Types.ObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!doc) throw HttpError.notFound('Tenant not found');
  return serialize(doc);
}
