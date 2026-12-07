import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { getQueryLogStats, listQueryLogs } from '../services/queryLog/queryLogService.js';

export async function listQueryLogsHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const result = await listQueryLogs(tenantId, req.query);
  res.json(result);
}

export async function getQueryLogStatsHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const stats = await getQueryLogStats(tenantId);
  res.json(stats);
}
