import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { Venue } from '../models/Venue.js';
import { Floor } from '../models/Floor.js';
import { FloorPlan } from '../models/FloorPlan.js';

export async function getAdminStatsHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);

  const [venueCount, floorCount, planCount] = await Promise.all([
    Venue.countDocuments({ tenantId }),
    Floor.countDocuments({ tenantId }),
    FloorPlan.countDocuments({ tenantId }),
  ]);

  res.json({ venueCount, floorCount, planCount });
}
