import { Router } from 'express';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { cleanupGraphWithAI } from '../services/graph/graphCleanupService.js';
import { HttpError } from '../utils/httpError.js';
import { injectTenant, tenantIdOrThrow } from '../middleware/injectTenant.js';
import { repairFloorGraph } from '../services/graph/graphRepairService.js';
import { recordAudit } from '../services/audit.js';

export const graphCleanupRouter = Router();

graphCleanupRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin);

/**
 * POST /api/graph/cleanup
 * Body: { locations: [{ id, name, type }] }
 * Returns: { locations: [...normalised...], changes: string[] }
 *
 * Caller applies the result via the normal PATCH /api/locations/:id endpoints.
 * This endpoint is stateless — it only calls GPT and returns suggestions.
 */
graphCleanupRouter.post(
  '/cleanup',
  asyncHandler(async (req, res) => {
    const { locations } = req.body;
    if (!Array.isArray(locations) || locations.length === 0) {
      throw HttpError.badRequest('locations must be a non-empty array');
    }
    const result = await cleanupGraphWithAI(locations);
    res.json(result);
  }),
);

/**
 * POST /api/graph/repair
 * Body: { floorId, maxGapM? }
 * Merges doubled points and joins path pieces that nearly touch, so every
 * place on the floor can be routed to. Returns what was changed.
 */
graphCleanupRouter.post(
  '/repair',
  injectTenant,
  asyncHandler(async (req, res) => {
    const floorId = String(req.body?.floorId ?? '');
    const maxGapM = Math.min(100, Math.max(1, Number(req.body?.maxGapM) || 25));
    const report = await repairFloorGraph(tenantIdOrThrow(req), floorId, { maxGapM, actorId: req.auth?.userId });
    recordAudit(req, 'graph.repair', floorId, report);
    res.json(report);
  }),
);
