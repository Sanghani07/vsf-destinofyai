import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

// FloorPlan = a single image of a floor plus the AI-extracted navigation
// graph. A floor can have multiple versions; only one is "current".
const floorPlanSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    floorId: { type: Schema.Types.ObjectId, ref: 'Floor', required: true, index: true },

    // Cloudinary asset
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    fileUrl: { type: String, required: true, trim: true },
    publicId: { type: String, required: true, trim: true },

    version: { type: Number, default: 1 },
    isCurrent: { type: Boolean, default: true, index: true },

    // Approximate physical dimensions (admin-confirmed or AI-inferred)
    widthMeters: { type: Number },
    heightMeters: { type: Number },
    scale: { type: Number },
    // Compass heading (degrees clockwise from north) that "up" on this plan
    // image points to. Lets live tracking compare the phone's compass with
    // route directions without guessing. null = not set.
    planUpHeadingDeg: { type: Number, min: 0, max: 360, default: null },
    // Where the plan's centre sits on Google Maps. With width/height and
    // planUpHeadingDeg this lays the plan over the satellite view.
    geoLat: { type: Number, min: -90, max: 90, default: null },
    geoLng: { type: Number, min: -180, max: 180, default: null },

    aiStatus: {
      type: String,
      enum: ['ready', 'pending', 'processing', 'ready_for_review', 'approved', 'failed'],
      default: 'ready',
      index: true,
    },
    aiError: { type: String },
    navigationGraph: { type: Schema.Types.Mixed, default: null },
    // Clean vector map for the patient view (Google-style rooms), extracted
    // from the CAD drawing by scripts/vectorize_dxf.py. Coordinates are
    // fractions of this plan image, like locations. Shape:
    //   { version, source, aspect, outline: [[[x,y]…]], rooms: [{ name, kind, poly, labelAt, areaSqft }] }
    vectorMap: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: 'floorPlans' },
);

floorPlanSchema.index({ tenantId: 1, floorId: 1, version: -1 });

floorPlanSchema.plugin(softDeletePlugin);

export const FloorPlan = model('FloorPlan', floorPlanSchema);
