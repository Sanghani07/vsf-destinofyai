import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import { getMyTenant, updateMyTenant } from '../services/tenant/tenantService.js';

export async function getMyTenantHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const tenant = await getMyTenant(tenantId);
  res.json({ tenant });
}

export async function updateMyTenantHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const tenant = await updateMyTenant(tenantId, req.body);
  recordAudit(req, 'tenant.update', tenant.id, { name: tenant.name });
  res.json({ tenant });
}
