import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const EDGE_TYPES = ['walk', 'lift', 'stairs', 'ramp'];
const DIRECTIONS = ['straight', 'left', 'right', 'slight-left', 'slight-right', 'u-turn'];

const edgeSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },

    fromLocationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true, index: true },
    toLocationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true, index: true },

    type: { type: String, enum: EDGE_TYPES, default: 'walk', required: true },
    // Distance in metres. For lifts/stairs, vertical metres approximated.
    distanceM: { type: Number, required: true, min: 0 },
    direction: { type: String, enum: DIRECTIONS, default: null },
    accessible: { type: Boolean, default: true },
    landmark: { type: String, trim: true, maxlength: 120, default: null },
    bidirectional: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'navigationEdges' },
);

// The pathfinder loads edges by venue. Compound index supports that hot path.
edgeSchema.index({ tenantId: 1, venueId: 1 });
// Querying edges that touch a specific location (e.g. cascade deletes).
edgeSchema.index({ tenantId: 1, fromLocationId: 1 });
edgeSchema.index({ tenantId: 1, toLocationId: 1 });

edgeSchema.plugin(softDeletePlugin);

export const NavigationEdge = model('NavigationEdge', edgeSchema);
