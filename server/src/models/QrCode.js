import { Schema, model } from 'mongoose';
import { softDeletePlugin } from './plugins/softDelete.js';

const qrCodeSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    venueId: { type: Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    floorId: { type: Schema.Types.ObjectId, ref: 'Floor', required: true },
    locationId: { type: Schema.Types.ObjectId, ref: 'Location', required: true },
    // Short opaque token rendered into the QR. Globally unique among live rows.
    code: { type: String, required: true, trim: true, index: true },
    label: { type: String, trim: true, maxlength: 120 },
    scanCount: { type: Number, default: 0 },
    lastScannedAt: { type: Date },
  },
  { timestamps: true, collection: 'qrCodes' },
);

qrCodeSchema.index({ tenantId: 1, venueId: 1, createdAt: -1 });
// Unique among live rows only — soft-deleted QR codes shouldn't block reuse.
qrCodeSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { isDeleted: false } });

qrCodeSchema.plugin(softDeletePlugin);

export const QrCode = model('QrCode', qrCodeSchema);
