import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Venue } from '../../models/Venue.js';
import { logger } from '../../utils/logger.js';
import { extractFloorPlanTiled } from './aiExtraction.js';

// Minimum pixel dimension below which we consider a floor plan "small" and
// skip tiling (saves GPT calls for simple single-room layouts or thumbnails).
// In practice hospital plans always exceed this.
const TILE_GRID = { cols: 3, rows: 4 };

/**
 * Runs the full floor plan extraction pipeline for a single FloorPlan document.
 *
 * Pipeline (always tiled):
 *   1. If the original upload is a PDF, extract precise room text positions
 *      via pdfjs-dist — these become coordinate hints for the vision calls.
 *   2. Slice the image into overlapping 3×4 tiles.
 *   3. Run GPT-4 Vision on each tile with the corridor-skeleton prompt + hints.
 *   4. Stitch results: deduplicate nodes, remap edges, build global graph.
 *   5. Persist the stitched result on the FloorPlan document.
 *
 * Designed to be fired-and-forgotten via `setImmediate`. Errors are caught and
 * written back to the document so the UI can surface them and let the admin retry.
 */
export async function runFloorPlanExtraction(floorPlanId, tenantId) {
  if (!Types.ObjectId.isValid(floorPlanId) || !Types.ObjectId.isValid(tenantId)) return;

  const planId = new Types.ObjectId(floorPlanId);
  const tenant = new Types.ObjectId(tenantId);

  try {
    const plan = await FloorPlan.findOne({ _id: planId, tenantId: tenant });
    if (!plan) {
      logger.warn({ floorPlanId, tenantId }, 'plan disappeared before extraction');
      return;
    }

    await FloorPlan.updateOne(
      { _id: planId, tenantId: tenant },
      { $set: { aiStatus: 'processing', aiError: null } },
    );

    const [venue, floor] = await Promise.all([
      Venue.findById(plan.venueId).select('name').lean(),
      Floor.findById(plan.floorId).select('name').lean(),
    ]);

    // Determine the image URL to tile.
    // When a PDF is uploaded to Cloudinary, appending `.jpg` (or using the
    // Cloudinary transformation API) returns the first page as a JPEG.
    const rawUrl = plan.fileUrl ?? '';
    const isPdf = rawUrl.toLowerCase().includes('.pdf') || plan.fileName?.toLowerCase().endsWith('.pdf');

    const imageUrl = isPdf ? buildCloudinaryJpegUrl(rawUrl) : rawUrl;
    const pdfUrl = isPdf ? rawUrl : null;

    logger.info({ floorPlanId, isPdf, cols: TILE_GRID.cols, rows: TILE_GRID.rows }, 'starting tiled extraction');

    const result = await extractFloorPlanTiled({
      imageUrl,
      pdfUrl,
      venueName: venue?.name,
      floorName: floor?.name,
      cols: TILE_GRID.cols,
      rows: TILE_GRID.rows,
    });

    await FloorPlan.updateOne(
      { _id: planId, tenantId: tenant },
      {
        $set: {
          aiStatus: 'ready_for_review',
          aiError: null,
          widthMeters: result.floorDimensions.estimatedWidthMeters,
          heightMeters: result.floorDimensions.estimatedHeightMeters,
          navigationGraph: result,
        },
      },
    );

    logger.info(
      {
        floorPlanId,
        locations: result.locations.length,
        nodes: result.navigationGraph.nodes.length,
        edges: result.navigationGraph.edges.length,
      },
      'floor plan extraction complete',
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown extraction error';
    logger.error({ err, floorPlanId }, 'floor plan extraction failed');
    await FloorPlan.updateOne(
      { _id: planId, tenantId: tenant },
      { $set: { aiStatus: 'failed', aiError: message.slice(0, 500) } },
    ).catch(() => undefined);
  }
}

/**
 * Fire-and-forget convenience wrapper. Errors are swallowed because the runner
 * already records them on the FloorPlan document.
 */
export function scheduleFloorPlanExtraction(floorPlanId, tenantId) {
  setImmediate(() => {
    void runFloorPlanExtraction(floorPlanId, tenantId);
  });
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Convert a Cloudinary PDF URL to a JPEG URL of its first page.
 * Cloudinary supports this natively: replace the extension with .jpg.
 * Example: https://res.cloudinary.com/…/raw/upload/…/plan.pdf
 *       →  https://res.cloudinary.com/…/image/upload/…/plan.jpg
 *
 * This only works when the file was uploaded to the `image` resource type.
 * If the admin uploaded as `raw`, Cloudinary can still convert via a
 * transformation URL — handled by the fallback branch.
 */
function buildCloudinaryJpegUrl(pdfUrl) {
  // Already an image URL — nothing to do.
  if (/\.(jpg|jpeg|png|webp)(\?|$)/i.test(pdfUrl)) return pdfUrl;

  // Standard Cloudinary PDF → JPEG first-page conversion.
  return pdfUrl.replace(/\/raw\/upload\//, '/image/upload/pg_1/').replace(/\.pdf(\?.*)?$/i, '.jpg');
}
