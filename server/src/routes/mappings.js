import { Router } from 'express';
import {
  destinationMappingCreateSchema,
  destinationMappingUpdateSchema,
  destinationMappingsBulkCreateSchema,
} from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  autoGenerateHandler,
  bulkCreateHandler,
  createHandler,
  deleteHandler,
  listByVenueHandler,
  updateHandler,
} from '../controllers/mappingController.js';

export const mappingsRouter = Router();

mappingsRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

mappingsRouter.get('/by-venue/:venueId', asyncHandler(listByVenueHandler));
mappingsRouter.post(
  '/by-venue/:venueId',
  validate(destinationMappingCreateSchema),
  asyncHandler(createHandler),
);
mappingsRouter.post(
  '/by-venue/:venueId/bulk',
  validate(destinationMappingsBulkCreateSchema),
  asyncHandler(bulkCreateHandler),
);
mappingsRouter.post(
  '/by-venue/:venueId/auto-generate',
  asyncHandler(autoGenerateHandler),
);
mappingsRouter.patch(
  '/:id',
  validate(destinationMappingUpdateSchema),
  asyncHandler(updateHandler),
);
mappingsRouter.delete('/:id', asyncHandler(deleteHandler));
