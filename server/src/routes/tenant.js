import { Router } from 'express';
import { tenantUpdateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  getMyTenantHandler,
  updateMyTenantHandler,
} from '../controllers/tenantController.js';

export const tenantRouter = Router();

tenantRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

tenantRouter.get('/', asyncHandler(getMyTenantHandler));
tenantRouter.patch('/', validate(tenantUpdateSchema), asyncHandler(updateMyTenantHandler));
