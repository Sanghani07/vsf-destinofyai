import { Schema, model } from 'mongoose';

const queryLogSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },

    source: { type: String, enum: ['web', 'whatsapp', 'kiosk'], default: 'web' },
    query: { type: String, required: true, trim: true, maxlength: 400 },
    language: { type: String, default: 'en', maxlength: 10 },

    fromLocationId: { type: Schema.Types.ObjectId, ref: 'Location' },
    destinationLocationId: { type: Schema.Types.ObjectId, ref: 'Location' },
    resolved: { type: Boolean, default: false, index: true },
    // How the destination was resolved: mapping (deterministic) or AI fallback.
    resolution: { type: String, enum: ['mapping', 'name_match', 'ai', 'unresolved'] },

    sessionId: { type: String, maxlength: 64 },
    ip: { type: String, maxlength: 64 },
    userAgent: { type: String, maxlength: 400 },

    // Total path distance in metres, when resolved.
    distanceM: { type: Number },
    cached: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'queryLogs' },
);

queryLogSchema.index({ tenantId: 1, venueId: 1, createdAt: -1 });
queryLogSchema.index({ tenantId: 1, resolved: 1, createdAt: -1 });

export const QueryLog = model('QueryLog', queryLogSchema);
