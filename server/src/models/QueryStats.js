import { Schema, model } from 'mongoose';

// One document per (tenantId, venueId) — never deleted.
// Tracks all-time query totals so the admin dashboard always shows lifetime counts.
const queryStatsSchema = new Schema(
  {
    tenantId:        { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    venueId:         { type: Schema.Types.ObjectId, ref: 'Venue',  required: true },
    totalQueries:    { type: Number, default: 0 },
    totalResolved:   { type: Number, default: 0 },
    totalUnresolved: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'queryStats' },
);

queryStatsSchema.index({ tenantId: 1, venueId: 1 }, { unique: true });

export const QueryStats = model('QueryStats', queryStatsSchema);
