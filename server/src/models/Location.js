import { Schema, model } from 'mongoose';
import { locationTypes } from '@destinofy/shared';
import { softDeletePlugin } from './plugins/softDelete.js';

// One list for the whole app (hospital types + event/campus types).
const LOCATION_TYPES = [...locationTypes];

const locationSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    floorId: { type: Schema.Types.ObjectId, ref: 'Floor', required: true, index: true },
    floorPlanId: { type: Schema.Types.ObjectId, ref: 'FloorPlan', default: null, index: true },

    name: { type: String, required: true, trim: true, maxlength: 120 },
    type: { type: String, enum: LOCATION_TYPES, default: 'Room', required: true },
    aliases: { type: [String], default: [] },

    status: { type: String, enum: ['pending', 'approved', 'archived'], default: 'approved' },
    isAIExtracted: { type: Boolean, default: false },

    // Normalised coords in [0..1] across the floor plan.
    x: { type: Number, required: true, min: 0, max: 1 },
    y: { type: Number, required: true, min: 0, max: 1 },

    // When type is Lift or Stairs, the location id this connects to on another floor.
    connectsToLocationId: { type: Schema.Types.ObjectId, ref: 'Location', default: null },

    // Admin-uploaded room photos shown to patients at their destination.
    photos: {
      type: [{ publicId: { type: String, required: true }, fileUrl: { type: String, required: true } }],
      default: [],
    },
  },
  { timestamps: true, collection: 'locations' },
);

// Common access patterns
locationSchema.index({ tenantId: 1, floorId: 1 });
locationSchema.index({ tenantId: 1, floorPlanId: 1 });
locationSchema.index({ tenantId: 1, venueId: 1, name: 1 });

locationSchema.plugin(softDeletePlugin);

export const Location = model('Location', locationSchema);
