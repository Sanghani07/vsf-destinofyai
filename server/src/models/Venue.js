import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const venueSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: String, default: '', trim: true, maxlength: 500 },
    entryPoints: { type: [String], default: [] },
    // Building location for the patient's outdoor Google map views.
    lat: { type: Number, min: -90, max: 90, default: null },
    lng: { type: Number, min: -180, max: 180, default: null },
    // Buildings / temple / playground… around the hospital, drawn as 3D
    // blocks on the patient map. Shape validated by campusFeatureSchema.
    campusFeatures: {
      type: [
        {
          _id: false,
          id: { type: String, required: true },
          kind: { type: String, required: true },
          name: { type: String, default: '' },
          lat: { type: Number, required: true },
          lng: { type: Number, required: true },
          widthM: { type: Number, required: true },
          depthM: { type: Number, required: true },
          heightM: { type: Number, required: true },
          rotationDeg: { type: Number, default: 0 },
          // Real footprint [[lng, lat], …] (OpenStreetMap import); optional.
          outline: { type: [[Number]], default: undefined },
        },
      ],
      default: [],
    },
  },
  { timestamps: true, collection: 'venues' },
);

venueSchema.index({ tenantId: 1, createdAt: -1 });

venueSchema.plugin(softDeletePlugin);

export const Venue = model('Venue', venueSchema);
