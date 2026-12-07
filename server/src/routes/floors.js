import { Router } from 'express';
import { floorUpdateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  deleteFloorHandler,
  updateFloorHandler,
} from '../controllers/floorController.js';

export const floorsRouter = Router();

floorsRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

floorsRouter.patch('/:id', validate(floorUpdateSchema), asyncHandler(updateFloorHandler));
floorsRouter.delete('/:id', asyncHandler(deleteFloorHandler));
