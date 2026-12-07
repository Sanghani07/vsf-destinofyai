import { Router } from 'express';
import { qrCreateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createHandler,
  deleteHandler,
  listByVenueHandler,
} from '../controllers/qrController.js';

export const qrCodesRouter = Router();

qrCodesRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

qrCodesRouter.get('/by-venue/:venueId', asyncHandler(listByVenueHandler));
qrCodesRouter.post('/', validate(qrCreateSchema), asyncHandler(createHandler));
qrCodesRouter.delete('/:id', asyncHandler(deleteHandler));
