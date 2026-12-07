import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const floorSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    order: { type: Number, default: 0 },
    status: { type: String, enum: ['active', 'archived'], default: 'active' },
    mapStyle: { type: String, enum: ['color', 'dark'], default: 'dark' },
  },
  { timestamps: true, collection: 'floors' },
);

// Common access pattern: list floors for a venue, sorted by order.
floorSchema.index({ tenantId: 1, venueId: 1, order: 1 });

floorSchema.plugin(softDeletePlugin);

export const Floor = model('Floor', floorSchema);
