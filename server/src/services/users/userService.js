import { Types } from 'mongoose';
import bcrypt from '../../utils/password.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { HttpError } from '../../utils/httpError.js';
import { serialize, serializeMany } from '../../utils/serialize.js';

const BCRYPT_ROUNDS = 12;

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

export async function listUsers(tenantId) {
  const docs = await User.find({ tenantId: toObjectId(tenantId) })
    .sort({ createdAt: 1 })
    .lean();
  return serializeMany(docs);
}

export async function createUser(tenantId, input) {
  const tenant = toObjectId(tenantId);

  const [exists, saExists] = await Promise.all([
    User.findOne({ email: input.email }).lean(),
    SuperAdmin.findOne({ email: input.email }).lean(),
  ]);
  if (exists || saExists) throw HttpError.conflict('An account with this email already exists');

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const doc = await User.create({
    tenantId: tenant,
    email: input.email,
    passwordHash,
    name: input.name,
    role: input.role,
    isActive: true,
  });
  return serialize(doc.toObject());
}

export async function updateUser(tenantId, currentUserId, id, input) {
  if (currentUserId === id && input.isActive === false) {
    throw HttpError.badRequest("You can't deactivate your own account");
  }
  if (currentUserId === id && input.role && input.role !== 'admin') {
    throw HttpError.badRequest("You can't downgrade your own role");
  }

  const update = {};
  if (input.name !== undefined) update.name = input.name;
  if (input.role !== undefined) update.role = input.role;
  if (input.isActive !== undefined) update.isActive = input.isActive;

  const doc = await User.findOneAndUpdate(
    { _id: toObjectId(id), tenantId: toObjectId(tenantId) },
    { $set: update },
    { new: true },
  ).lean();
  if (!doc) throw HttpError.notFound('User not found');
  return serialize(doc);
}

export async function deleteUser(tenantId, currentUserId, id) {
  if (currentUserId === id) {
    throw HttpError.badRequest("You can't delete your own account");
  }
  const user = await User.findOne({
    _id: toObjectId(id),
    tenantId: toObjectId(tenantId),
  }).select('_id').lean();
  if (!user) throw HttpError.notFound('User not found');
  await User.softDeleteById(user._id, currentUserId);
}
