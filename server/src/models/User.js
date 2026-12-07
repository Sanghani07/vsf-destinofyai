import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const userSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    role: { type: String, enum: ['admin', 'staff'], default: 'admin', required: true },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    failedLoginCount: { type: Number, default: 0 },
    lockedUntil: { type: Date },
    // True when the account was created by super-admin (or just seeded)
    // and the holder hasn't picked their own password yet. While this is
    // true, the only allowed action is changing the password.
    forcePasswordChange: { type: Boolean, default: false },
    // Bumped to invalidate every outstanding token for this user at once
    // (soft-delete, tenant suspend, password change). requireAuth rejects
    // any token whose embedded version doesn't match this.
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'users' },
);

// Email is unique per tenant for live rows — soft-deleted users don't
// block someone with the same email from being re-added later.
userSchema.index(
  { tenantId: 1, email: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

userSchema.plugin(softDeletePlugin);

export const User = model('User', userSchema);
