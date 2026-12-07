import { Router } from 'express';
import { edgeCreateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createHandler,
  deleteHandler,
  listByVenueHandler,
  updateHandler,
} from '../controllers/edgeController.js';

// Updates accept any subset of edge fields (excluding endpoints which are
// immutable — delete + recreate is the right gesture for re-pointing).
const edgeUpdateSchema = edgeCreateSchema
  .partial()
  .omit({ fromLocationId: true, toLocationId: true });

export const edgesRouter = Router();

edgesRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

edgesRouter.get('/by-venue/:venueId', asyncHandler(listByVenueHandler));
edgesRouter.post('/', validate(edgeCreateSchema), asyncHandler(createHandler));
edgesRouter.patch('/:id', validate(edgeUpdateSchema), asyncHandler(updateHandler));
edgesRouter.delete('/:id', asyncHandler(deleteHandler));
