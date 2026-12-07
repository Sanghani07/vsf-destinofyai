import { Schema, model } from 'mongoose';

const otpRequestSchema = new Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    purpose: { type: String, enum: ['reset', 'login'], required: true },
    otp: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    // Send-rate-limit bookkeeping: kept on the same row so re-sending an
    // OTP (which dedup-replaces the previous code) still accumulates
    // toward the per-window cap.
    sendCount: { type: Number, default: 1 },
    firstSentAt: { type: Date, required: true },
    // TTL — Mongo auto-purges documents whose expiresAt is in the past.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'otpRequests' },
);

otpRequestSchema.index({ email: 1, purpose: 1, createdAt: -1 });
otpRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OtpRequest = model('OtpRequest', otpRequestSchema);
