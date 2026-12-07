import { Router } from 'express';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getAdminStatsHandler } from '../controllers/adminController.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

adminRouter.get('/stats', asyncHandler(getAdminStatsHandler));
