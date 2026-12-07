import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createQrCode,
  deleteQrCode,
  listQrCodes,
} from '../services/navigation/qrService.js';

export async function listByVenueHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const qrCodes = await listQrCodes(tenantId, req.params.venueId);
  res.json({ qrCodes });
}

export async function createHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const qrCode = await createQrCode(tenantId, req.body);
  recordAudit(req, 'qr.create', qrCode.id, { code: qrCode.code });
  res.status(201).json({ qrCode });
}

export async function deleteHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteQrCode(tenantId, req.params.id, req.auth?.userId);
  recordAudit(req, 'qr.delete', req.params.id);
  res.status(204).end();
}
