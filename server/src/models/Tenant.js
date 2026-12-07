import { Schema, model } from 'mongoose';

const tenantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    domain: { type: String, trim: true, lowercase: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true, collection: 'tenants' },
);

export const Tenant = model('Tenant', tenantSchema);
