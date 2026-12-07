import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

// In-memory rate limiting is enough for a single-instance deployment at our
// current scale. If we ever scale to multiple Node instances behind a load
// balancer, swap to a shared store (e.g. mongo-backed) here.
//
// Tests skip the limiter entirely so supertest can replay flows freely.
const skipInTest = () => env.isTest;

export const authLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many auth attempts' } },
});

export const generalLimiter = rateLimit({
  windowMs: 60_000,
  limit: 200,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTest,
});

export const publicNavigateLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: skipInTest,
});
