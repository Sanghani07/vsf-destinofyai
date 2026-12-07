import { Router } from 'express';
import mongoose from 'mongoose';
import { asyncHandler } from '../utils/asyncHandler.js';

export const healthRouter = Router();

healthRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const mongoOk = mongoose.connection.readyState === 1;
    res.status(mongoOk ? 200 : 503).json({
      ok: mongoOk,
      services: { mongo: mongoOk },
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  }),
);
