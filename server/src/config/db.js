import mongoose from 'mongoose';
import { env } from './env.js';

mongoose.set('strictQuery', true);

// Make every Mongoose document return `id` (not `_id`) in JSON output and
// strip internal fields. Applied globally before any schema is loaded.
mongoose.plugin((schema) => {
  const transform = (_doc, ret) => {
    if (ret._id) ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;
    if ('passwordHash' in ret) delete ret.passwordHash;
    return ret;
  };
  schema.set('toJSON', { virtuals: true, versionKey: false, transform });
  schema.set('toObject', { virtuals: true, versionKey: false, transform });
});

export async function connectDb() {
  try {
    await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
    console.log('MongoDB connected');
  } catch (error) {
    console.error('MongoDB connection error:', error.message);
    process.exit(1);
  }
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
