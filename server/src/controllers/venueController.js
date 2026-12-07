import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createVenue,
  deleteVenue,
  getVenue,
  listVenues,
  updateVenue,
} from '../services/venue/venueService.js';

export async function listVenuesHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const venues = await listVenues(tenantId);
  res.json({ venues });
}

export async function getVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const venue = await getVenue(tenantId, req.params.id);
  res.json({ venue });
}

export async function createVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const venue = await createVenue(tenantId, req.body);
  recordAudit(req, 'venue.create', venue.id, { name: venue.name });
  res.status(201).json({ venue });
}

export async function updateVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const venue = await updateVenue(tenantId, req.params.id, req.body);
  recordAudit(req, 'venue.update', venue.id);
  res.json({ venue });
}

export async function deleteVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteVenue(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'venue.delete', req.params.id);
  res.status(204).end();
}
