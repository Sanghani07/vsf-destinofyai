// Required env so config/env.js validation passes when test files import
// modules that pull `env` transitively. Set BEFORE any app code is imported.
process.env.NODE_ENV = 'test';
process.env.PORT = '4001';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';
process.env.PUBLIC_URL = 'http://localhost:4001';
process.env.MONGODB_URI = 'mongodb://placeholder/destinofy_test';
process.env.JWT_ACCESS_SECRET = 'a'.repeat(48);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(48);
process.env.JWT_ACCESS_TTL_MIN = '15';
process.env.JWT_REFRESH_TTL_DAYS = '7';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAMESITE = 'lax';
process.env.ALLOW_REGISTRATION = 'true';
// Tests exercise the real OTP flow, even if a dev .env turns it off.
process.env.SKIP_LOGIN_OTP = 'false';
process.env.SUPERADMIN_STATIC_PASSWORD = 'false';
process.env.STATIC_ADMIN_EMAIL = '';

// Side-effect import: triggers the mongoose plugin in db.js so every model
// gets the toJSON / toObject transform. Must come AFTER the env vars above.
await import('../src/config/db.js');

import { afterAll, beforeAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let mongo;

beforeAll(async () => {
  // Replica set is required so Mongoose can run multi-document transactions.
  // (We don't use any currently, but supporting them keeps the test infra
  // robust if a future service adds one.) Single-node replset is enough.
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
