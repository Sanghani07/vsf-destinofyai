import { Types } from 'mongoose';
import { InstructionCache } from '../../models/InstructionCache.js';
import { logger } from '../../utils/logger.js';

// Drops the rendered-instruction cache for a venue. Call after any mutation
// that could change a route — location move, edge add/remove/edit, location
// delete, plan import.
//
// Best-effort: failures are logged but never block the user-facing mutation.
export function invalidateInstructionCache(tenantId, venueId) {
  if (!Types.ObjectId.isValid(tenantId) || !Types.ObjectId.isValid(venueId)) return;
  void InstructionCache.deleteMany({
    tenantId: new Types.ObjectId(tenantId),
    venueId: new Types.ObjectId(venueId),
  }).catch((err) => logger.warn({ err, tenantId, venueId }, 'cache invalidation failed'));
}
