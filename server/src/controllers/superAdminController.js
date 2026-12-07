import { z } from 'zod';
import { createSuperAdminSchema, createTenantWithAdminSchema } from '@destinofy/shared';
import {
  createTenantWithAdmin,
  deleteTenantPermanently,
  getTenantDetail,
  listTenantAuditLogs,
  listTenantsWithStats,
  setTenantActive,
} from '../services/superAdmin/tenantService.js';
import {
  createSuperAdmin,
  deleteSuperAdmin,
  listSuperAdmins,
} from '../services/superAdmin/operatorService.js';
import { listSuperAdminActivity } from '../services/superAdmin/activityService.js';
import { recordAudit } from '../services/audit.js';

export async function listTenantsHandler(_req, res) {
  const tenants = await listTenantsWithStats();
  res.json({ tenants });
}

export async function getTenantHandler(req, res) {
  const tenant = await getTenantDetail(req.params.id);
  res.json({ tenant });
}

const setActiveSchema = z.object({ isActive: z.boolean() });

export async function setTenantActiveHandler(req, res) {
  const parsed = setActiveSchema.parse(req.body);
  const tenant = await setTenantActive(req.params.id, parsed.isActive);
  recordAudit(req, parsed.isActive ? 'tenant.activate' : 'tenant.suspend', req.params.id);
  res.json({ tenant });
}

export async function deleteTenantHandler(req, res) {
  await deleteTenantPermanently(req.params.id);
  recordAudit(req, 'tenant.delete', req.params.id);
  res.status(204).end();
}

// Onboard a brand-new hospital. Body: { hospitalName, name, email }.
// Response includes a one-time tempPassword the super-admin must share
// with the new admin; the new admin is forced to rotate it on first login.
export async function createTenantHandler(req, res) {
  const input = createTenantWithAdminSchema.parse(req.body);
  const result = await createTenantWithAdmin(input);
  recordAudit(req, 'tenant.create', result.tenant.id);
  res.status(201).json(result);
}

const auditLogQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  action: z.string().trim().max(80).optional(),
  before: z.string().datetime().optional(),
});

// Audit log for a tenant — every create/update/delete by their admins
// plus any super-admin action scoped to this tenant.
export async function listTenantAuditLogsHandler(req, res) {
  const opts = auditLogQuerySchema.parse(req.query);
  const logs = await listTenantAuditLogs(req.params.id, opts);
  res.json({ logs });
}

/* ----------------------- Operators (super-admins) ------------------------ */

// Roster of all super-admins (primary + non-primary). Every super-admin
// can read this; only the primary can remove non-primary entries.
export async function listSuperAdminsHandler(_req, res) {
  const admins = await listSuperAdmins();
  res.json({ admins });
}

// Onboard another super-admin. Generates a one-time temp password the
// caller must share via a trusted channel; the new operator is forced
// to rotate it on first login.
export async function createSuperAdminHandler(req, res) {
  const input = createSuperAdminSchema.parse(req.body);
  const result = await createSuperAdmin(input);
  recordAudit(req, 'superAdmin.create', result.admin.id, { email: result.admin.email });
  res.status(201).json(result);
}

// Soft-removes a non-primary super-admin. Only the primary can call
// this (enforced by requirePrimarySuperAdmin in the router).
export async function deleteSuperAdminHandler(req, res) {
  await deleteSuperAdmin({ targetId: req.params.id, actorId: req.auth.userId });
  recordAudit(req, 'superAdmin.delete', req.params.id);
  res.status(204).end();
}

// Global super-admin activity log — every action with actorRole = 'super_admin'
// across every tenant. Surfaced on the operator dashboard so the team
// can see who did what.
export async function listSuperAdminActivityHandler(req, res) {
  const opts = auditLogQuerySchema.parse(req.query);
  const logs = await listSuperAdminActivity(opts);
  res.json({ logs });
}
