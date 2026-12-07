import { Schema, model } from 'mongoose';

const jwtBlacklistSchema = new Schema(
  {
    jti: { type: String, required: true, unique: true, index: true },
    // Auto-expire so the collection self-cleans.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'jwtBlacklist' },
);

jwtBlacklistSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const JwtBlacklist = model('JwtBlacklist', jwtBlacklistSchema);
