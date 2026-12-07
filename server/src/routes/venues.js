import { Router } from 'express';
import {
  venueCreateSchema,
  venueUpdateSchema,
  floorCreateSchema,
} from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createVenueHandler,
  deleteVenueHandler,
  getVenueHandler,
  listVenuesHandler,
  updateVenueHandler,
} from '../controllers/venueController.js';
import {
  createFloorHandler,
  listFloorsHandler,
} from '../controllers/floorController.js';

export const venuesRouter = Router();

venuesRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

venuesRouter.get('/', asyncHandler(listVenuesHandler));
venuesRouter.post('/', validate(venueCreateSchema), asyncHandler(createVenueHandler));
venuesRouter.get('/:id', asyncHandler(getVenueHandler));
venuesRouter.patch('/:id', validate(venueUpdateSchema), asyncHandler(updateVenueHandler));
venuesRouter.delete('/:id', asyncHandler(deleteVenueHandler));

// Nested floors under a venue
venuesRouter.get('/:venueId/floors', asyncHandler(listFloorsHandler));
venuesRouter.post(
  '/:venueId/floors',
  validate(floorCreateSchema),
  asyncHandler(createFloorHandler),
);
