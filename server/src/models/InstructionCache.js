import { Schema, model } from 'mongoose';

const instructionCacheSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },

    fromLocationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true },
    toLocationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true },
    language: { type: String, required: true, default: 'en', maxlength: 10 },
    accessible: { type: Boolean, default: false },

    // Rendered turn-by-turn step text.
    steps: {
      type: [
        new Schema(
          {
            index: Number,
            text: String,
            type: String,
            distanceM: Number,
            direction: String,
            landmark: String,
            fromLocationId: { type: Schema.Types.ObjectId, ref: 'Location' },
            toLocationId: { type: Schema.Types.ObjectId, ref: 'Location' },
            floorId: { type: Schema.Types.ObjectId, ref: 'Floor' },
          },
          { _id: false },
        ),
      ],
      default: [],
    },

    totalDistanceM: { type: Number, required: true, default: 0 },
    estimatedMinutes: { type: Number, required: true, default: 0 },
    floorSequence: { type: [Schema.Types.ObjectId], default: [] },

    // Auto-expire after 24h so stale results don't stick around forever.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'instructionCache' },
);

instructionCacheSchema.index(
  { tenantId: 1, venueId: 1, fromLocationId: 1, toLocationId: 1, language: 1, accessible: 1 },
  { unique: true },
);
instructionCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const InstructionCache = model('InstructionCache', instructionCacheSchema);
