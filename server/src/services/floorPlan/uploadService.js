import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { env } from '../../config/env.js';
import { buildUploadSignature } from '../../config/cloudinary.js';
import { HttpError } from '../../utils/httpError.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

// Issues a signed Cloudinary upload payload scoped to a specific floor.
// The folder + public_id are committed in the signature, so the client
// cannot upload anywhere else with our credentials.
export async function createUploadSignature(tenantId, floorId) {
  const tenant = toObjectId(tenantId);
  const floor = await Floor.findOne({ _id: toObjectId(floorId), tenantId: tenant }).lean();
  if (!floor) throw HttpError.notFound('Floor not found');

  const folder = `${env.CLOUDINARY_UPLOAD_FOLDER}/${tenantId}/${floorId}`;
  const publicId = `${Date.now()}_${randomBytes(6).toString('hex')}`;

  return {
    floorId: String(floor._id),
    venueId: String(floor.venueId),
    upload: buildUploadSignature({ folder, publicId }),
  };
}
