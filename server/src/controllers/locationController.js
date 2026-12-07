import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createLocation,
  createLocationPhotoSignature,
  deleteLocation,
  listLocationsByFloor,
  listLocationsByVenue,
  updateLocation,
} from '../services/graph/locationService.js';

export async function listByFloorHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const locations = await listLocationsByFloor(tenantId, req.params.floorId);
  res.json({ locations });
}

export async function listByVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const locations = await listLocationsByVenue(tenantId, req.params.venueId);
  res.json({ locations });
}

export async function createHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const location = await createLocation(tenantId, req.body);
  recordAudit(req, 'location.create', location.id, { name: location.name });
  res.status(201).json({ location });
}

export async function updateHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const location = await updateLocation(tenantId, req.params.id, req.body);
  recordAudit(req, 'location.update', location.id);
  res.json({ location });
}

export async function deleteHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteLocation(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'location.delete', req.params.id);
  res.status(204).end();
}

export async function photoSignatureHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const result = await createLocationPhotoSignature(tenantId, req.params.id);
  res.json(result);
}
