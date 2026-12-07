import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createFloor,
  deleteFloor,
  listFloors,
  updateFloor,
} from '../services/venue/floorService.js';

export async function listFloorsHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const floors = await listFloors(tenantId, req.params.venueId);
  res.json({ floors });
}

export async function createFloorHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const floor = await createFloor(tenantId, req.params.venueId, req.body);
  recordAudit(req, 'floor.create', floor.id, { name: floor.name });
  res.status(201).json({ floor });
}

export async function updateFloorHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const floor = await updateFloor(tenantId, req.params.id, req.body);
  recordAudit(req, 'floor.update', floor.id);
  res.json({ floor });
}

export async function deleteFloorHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteFloor(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'floor.delete', req.params.id);
  res.status(204).end();
}
