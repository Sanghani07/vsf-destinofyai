import { Router } from 'express';
import { locationCreateSchema, locationUpdateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createHandler,
  deleteHandler,
  listByFloorHandler,
  listByVenueHandler,
  photoSignatureHandler,
  updateHandler,
} from '../controllers/locationController.js';

export const locationsRouter = Router();

locationsRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

locationsRouter.get('/by-floor/:floorId', asyncHandler(listByFloorHandler));
locationsRouter.get('/by-venue/:venueId', asyncHandler(listByVenueHandler));
locationsRouter.post('/', validate(locationCreateSchema), asyncHandler(createHandler));
locationsRouter.patch('/:id', validate(locationUpdateSchema), asyncHandler(updateHandler));
locationsRouter.delete('/:id', asyncHandler(deleteHandler));
locationsRouter.post('/:id/photos/signature', asyncHandler(photoSignatureHandler));
