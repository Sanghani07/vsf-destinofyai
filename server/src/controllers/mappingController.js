import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  bulkCreateMappings,
  createMapping,
  deleteMapping,
  listMappingsByVenue,
  updateMapping,
} from '../services/graph/mappingService.js';
import { generateMappingSuggestions } from '../services/graph/mappingAi.js';

export async function listByVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const mappings = await listMappingsByVenue(tenantId, req.params.venueId);
  res.json({ mappings });
}

export async function createHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const mapping = await createMapping(tenantId, req.params.venueId, req.body);
  recordAudit(req, 'mapping.create', mapping.id, { keyword: mapping.keyword });
  res.status(201).json({ mapping });
}

export async function bulkCreateHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const result = await bulkCreateMappings(tenantId, req.params.venueId, req.body);
  recordAudit(req, 'mapping.bulkCreate', req.params.venueId, result);
  res.status(201).json(result);
}

export async function updateHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const mapping = await updateMapping(tenantId, req.params.id, req.body);
  recordAudit(req, 'mapping.update', mapping.id);
  res.json({ mapping });
}

export async function deleteHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteMapping(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'mapping.delete', req.params.id);
  res.status(204).end();
}

export async function autoGenerateHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const suggestions = await generateMappingSuggestions(tenantId, req.params.venueId);
  res.json({ suggestions });
}
