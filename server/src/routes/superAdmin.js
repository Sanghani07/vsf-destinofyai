import { Router } from 'express';
import {
  blockIfForcedPasswordChange,
  requireAuth,
  requirePrimarySuperAdmin,
  requireSuperAdmin,
} from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createSuperAdminHandler,
  createTenantHandler,
  deleteSuperAdminHandler,
  deleteTenantHandler,
  getTenantHandler,
  listSuperAdminActivityHandler,
  listSuperAdminsHandler,
  listTenantAuditLogsHandler,
  listTenantsHandler,
  setTenantActiveHandler,
} from '../controllers/superAdminController.js';

// Operator console — accessible only to SuperAdmin users.
//
// Routes here intentionally do NOT use injectTenant. The whole point is
// cross-tenant access. Each handler calls services that scope by an
// explicit tenantId from the URL.
export const superAdminRouter = Router();

superAdminRouter.use(requireAuth, blockIfForcedPasswordChange, requireSuperAdmin);

superAdminRouter.get('/tenants', asyncHandler(listTenantsHandler));
superAdminRouter.post('/tenants', asyncHandler(createTenantHandler));
superAdminRouter.get('/tenants/:id', asyncHandler(getTenantHandler));
superAdminRouter.get('/tenants/:id/audit-logs', asyncHandler(listTenantAuditLogsHandler));
superAdminRouter.patch('/tenants/:id/active', asyncHandler(setTenantActiveHandler));
superAdminRouter.delete('/tenants/:id', asyncHandler(deleteTenantHandler));

// Super-admin roster + global activity feed
superAdminRouter.get('/admins', asyncHandler(listSuperAdminsHandler));
superAdminRouter.post('/admins', asyncHandler(createSuperAdminHandler));
superAdminRouter.delete(
  '/admins/:id',
  requirePrimarySuperAdmin,
  asyncHandler(deleteSuperAdminHandler),
);
superAdminRouter.get('/activity', asyncHandler(listSuperAdminActivityHandler));
