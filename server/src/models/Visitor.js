import { Schema, model } from 'mongoose';

// A festival visitor who signed in on the visitor website: either with Google
// (any Google account, or a Parul University one) or, before Google sign-in was
// set up, with name, institute, mobile and email (mobile proven by SMS code).
// `code` is their unique ID, shown as a QR code in "About you".
const visitorSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    name: { type: String, trim: true, maxlength: 120, required: true },
    institute: { type: String, trim: true, maxlength: 200, default: '' },
    // Not asked for with Google sign-in (left unset then).
    phone: { type: String, trim: true, maxlength: 15 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200, required: true },
    code: { type: String, required: true },
    // How they signed in: 'google' / 'parul' (Google, Parul University account) / 'phone'.
    authProvider: { type: String, enum: ['google', 'parul', 'phone'], default: 'phone' },
    googleSub: { type: String, default: null },
    verifiedAt: { type: Date, default: null },
    // True once the mobile number was proven with an SMS code (false while
    // no SMS service is set up and visitors sign in without a code).
    phoneVerified: { type: Boolean, default: false },
    // One-time code (hashed), its expiry, wrong tries and when it was last sent.
    otpHash: { type: String, default: null },
    otpExpiresAt: { type: Date, default: null },
    otpAttempts: { type: Number, default: 0 },
    otpSentAt: { type: Date, default: null },
    // SMS cost guard: codes sent in the current hour.
    otpWindowStart: { type: Date, default: null },
    otpSendCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'visitors' },
);

// Unique only among visitors that have a mobile number (Google sign-ins don't).
visitorSchema.index({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
// One account per mobile number and one per email address.
visitorSchema.index({ tenantId: 1, email: 1 }, { unique: true });
visitorSchema.index({ code: 1 }, { unique: true });

export const Visitor = model('Visitor', visitorSchema);
