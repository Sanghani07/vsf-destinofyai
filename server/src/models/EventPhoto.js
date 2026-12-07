import { Schema, model } from 'mongoose';

// One face found in an event photo. The descriptor is the 128-number face
// signature computed in the browser (face-api); two descriptors of the same
// person sit close together, which is how a selfie finds its photos.
const faceSchema = new Schema(
  {
    descriptor: { type: [Number], required: true },
    // Face position as fractions (0–1) of the photo's width / height.
    box: {
      x: { type: Number, required: true },
      y: { type: Number, required: true },
      width: { type: Number, required: true },
      height: { type: Number, required: true },
    },
  },
  { _id: false },
);

const eventPhotoSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true, index: true },
    // Paths under /uploads (e.g. "event-photos/<tenantId>/<name>.jpg").
    filePath: { type: String, required: true },
    thumbPath: { type: String },
    originalName: { type: String, trim: true, maxlength: 255 },
    bytes: { type: Number, default: 0 },
    width: { type: Number },
    height: { type: Number },
    faces: { type: [faceSchema], default: [] },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'eventPhotos' },
);

eventPhotoSchema.index({ tenantId: 1, createdAt: -1 });

export const EventPhoto = model('EventPhoto', eventPhotoSchema);
