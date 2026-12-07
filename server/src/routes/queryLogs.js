import { Router } from 'express';
import { queryLogFilterSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getQueryLogStatsHandler, listQueryLogsHandler } from '../controllers/queryLogController.js';

export const queryLogsRouter = Router();

queryLogsRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

queryLogsRouter.get('/stats', asyncHandler(getQueryLogStatsHandler));
queryLogsRouter.get(
  '/',
  validate(queryLogFilterSchema, 'query'),
  asyncHandler(listQueryLogsHandler),
);
