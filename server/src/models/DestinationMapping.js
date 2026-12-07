import { Schema, model } from 'mongoose';
import { locationTypes } from '@destinofy/shared';
import { softDeletePlugin } from './plugins/softDelete.js';

const MAPPING_TYPES = [...locationTypes];

const mappingSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    keyword: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    locationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true, index: true },
    type: { type: String, enum: MAPPING_TYPES, default: 'Department' },
  },
  { timestamps: true, collection: 'destinationMappings' },
);

// Keyword is case-insensitive unique per venue — patient queries hit this index.
// Partial unique index: only enforces uniqueness on live rows so a
// recreated mapping with the same keyword as a soft-deleted one is fine.
mappingSchema.index(
  { tenantId: 1, venueId: 1, keyword: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);

mappingSchema.plugin(softDeletePlugin);

export const DestinationMapping = model('DestinationMapping', mappingSchema);
