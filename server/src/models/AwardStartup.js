import { Schema, model } from 'mongoose';

// A startup entered for the festival's People's Choice award — one row of
// the registration sheet. Text fields are kept as submitted (funding and
// revenue formats vary, so they stay text).
const awardStartupSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    founders: { type: String, trim: true, maxlength: 300, default: '' },
    department: { type: String, trim: true, maxlength: 200, default: '' },
    institute: { type: String, trim: true, maxlength: 200, default: '' },
    stage: { type: String, trim: true, maxlength: 100, default: '' },
    usp: { type: String, trim: true, maxlength: 2000, default: '' },
    achievements: { type: String, trim: true, maxlength: 2000, default: '' },
    funding: { type: String, trim: true, maxlength: 200, default: '' },
    revenue: { type: String, trim: true, maxlength: 200, default: '' },
    links: { type: String, trim: true, maxlength: 1000, default: '' },
    // Admin-only contact (never sent to visitors).
    email: { type: String, trim: true, maxlength: 200, default: '' },
    phone: { type: String, trim: true, maxlength: 40, default: '' },
    order: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'awardStartups' },
);

awardStartupSchema.index({ tenantId: 1, order: 1 });

export const AwardStartup = model('AwardStartup', awardStartupSchema);
