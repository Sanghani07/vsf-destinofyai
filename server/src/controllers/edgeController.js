import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createEdge,
  deleteEdge,
  listEdgesByVenue,
  updateEdge,
} from '../services/graph/edgeService.js';

export async function listByVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const edges = await listEdgesByVenue(tenantId, req.params.venueId);
  res.json({ edges });
}

export async function createHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const edge = await createEdge(tenantId, req.body);
  recordAudit(req, 'edge.create', edge.id);
  res.status(201).json({ edge });
}

export async function updateHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const edge = await updateEdge(tenantId, req.params.id, req.body);
  recordAudit(req, 'edge.update', edge.id);
  res.json({ edge });
}

export async function deleteHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteEdge(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'edge.delete', req.params.id);
  res.status(204).end();
}
