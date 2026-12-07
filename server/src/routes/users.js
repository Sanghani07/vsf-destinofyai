import { Router } from 'express';
import { userCreateSchema, userUpdateSchema } from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createUserHandler,
  deleteUserHandler,
  listUsersHandler,
  updateUserHandler,
} from '../controllers/userController.js';

export const usersRouter = Router();

usersRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

usersRouter.get('/', asyncHandler(listUsersHandler));
usersRouter.post('/', validate(userCreateSchema), asyncHandler(createUserHandler));
usersRouter.patch('/:id', validate(userUpdateSchema), asyncHandler(updateUserHandler));
usersRouter.delete('/:id', asyncHandler(deleteUserHandler));
