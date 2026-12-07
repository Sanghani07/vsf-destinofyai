import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const superAdminSchema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    // True when the seeded delivery password hasn't been rotated yet, or
    // when a future ops admin gets a freshly created account.
    forcePasswordChange: { type: Boolean, default: false },
    // Bumped to invalidate every outstanding token at once (password
    // change, soft delete). requireAuth rejects tokens whose version
    // doesn't match.
    tokenVersion: { type: Number, default: 0 },
    // The seeded super-admin gets `isPrimary: true` and is the only
    // operator allowed to remove other super-admins. Subsequent
    // operators created from the dashboard are non-primary — full powers
    // otherwise, but they can't delete anyone.
    isPrimary: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, collection: 'superAdmins' },
);

// Unique email among live super-admins. Soft-deleted rows don't block
// re-adding the same email later.
superAdminSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

superAdminSchema.plugin(softDeletePlugin);

export const SuperAdmin = model('SuperAdmin', superAdminSchema);
