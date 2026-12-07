import { z } from 'zod';
import { getOpenAI, openaiModels } from '../../config/openai.js';
import { processInTiles } from './tileProcessor.js';
import { extractTextHintsFromPdf } from './pdfTextExtractor.js';

// ── Zod schemas ──────────────────────────────────────────────────────────────

const locationTypeSchema = z.enum([
  'Room', 'Department', 'Service', 'Doctor',
  'Entrance', 'Lift', 'Stairs', 'Ramp',
  'Junction', 'Restroom', 'Other',
]);

// Three-tier node model: room → door → junction → junction ...
// "door" is the corridor-side entry of a room. This is the key structural
// addition that forces Dijkstra to route through corridors instead of
// drawing straight lines through walls.
const nodeTypeSchema = z.enum(['room', 'door', 'junction', 'lift', 'stairs']);

const extractionResponseSchema = z.object({
  floorDimensions: z.object({
    estimatedWidthMeters: z.number().positive(),
    estimatedHeightMeters: z.number().positive(),
    totalAreaMeters: z.number().positive().optional(),
    confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  }),
  locations: z
    .array(
      z.object({
        name: z.string().min(1),
        type: locationTypeSchema,
        x: z.number().min(0).max(100),
        y: z.number().min(0).max(100),
      }),
    )
    .default([]),
  navigationGraph: z
    .object({
      nodes: z
        .array(
          z.object({
            id: z.string().min(1),
            x: z.number().min(0).max(100),
            y: z.number().min(0).max(100),
            type: nodeTypeSchema,
            label: z.string().optional(),
          }),
        )
        .default([]),
      edges: z
        .array(
          z.object({
            fromId: z.string().min(1),
            toId: z.string().min(1),
            distance: z.number().nonnegative(),
            direction: z.string().optional(),
            pathType: z.enum(['walk', 'lift', 'stairs', 'ramp']).default('walk'),
          }),
        )
        .default([]),
    })
    .default({ nodes: [], edges: [] }),
});

// ── System prompt for single-image fallback ──────────────────────────────────
// Used when the floor plan is small enough to process in one shot.
// The tiled path uses a different per-tile prompt (see tileProcessor.js).

const SINGLE_IMAGE_SYSTEM_PROMPT = `You are an expert hospital floor plan analyser. Extract a CORRIDOR SKELETON navigation graph.

━━━ THREE NODE TYPES ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
• "room"     — named destination (ward, OPD, department, restroom, etc.)
• "door"     — the corridor-side entry point of a room. Place it AT the corridor
               opening (NOT inside the room). One door per room, always.
• "junction" — every corridor intersection, T-junction, 4-way cross, or corner
               where the walking direction changes.

━━━ EDGE RULES (CRITICAL) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
1. NEVER draw an edge through a wall, solid area, or another room.
2. Every edge lies entirely inside the open corridor (white walking space).
3. Room → Door        :  0.3–1 m, straight from room centre to corridor opening.
4. Door → Junction    :  along the corridor only.
5. Junction→Junction  :  along corridor centreline, no shortcuts through rooms.
6. Max edge length = 15 m. Longer corridors get intermediate junction nodes.
7. Every room must be reachable from the nearest entrance via the graph.

━━━ COORDINATE SYSTEM ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Percentages 0–100. x=0 left edge, x=100 right edge. y=0 top, y=100 bottom.
Place at the visual centre of each feature.

━━━ OUTPUT ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Return JSON ONLY. No prose, no markdown fences.
{
  "floorDimensions": { "estimatedWidthMeters": n, "estimatedHeightMeters": n,
                       "totalAreaMeters": n, "confidence": "high"|"medium"|"low" },
  "locations": [{ "name": string, "type": <locationType>, "x": 0-100, "y": 0-100 }],
  "navigationGraph": {
    "nodes": [{ "id": string, "x": 0-100, "y": 0-100, "type": <nodeType>, "label": string? }],
    "edges": [{ "fromId": string, "toId": string, "distance": metres,
                "direction": cardinal?, "pathType": "walk"|"lift"|"stairs"|"ramp" }]
  }
}`;

// ── Public API ───────────────────────────────────────────────────────────────

/**
 * Primary extraction entry point. Chooses the right strategy based on file type
 * and image complexity.
 *
 * Strategy:
 *   PDF  →  pdfTextExtractor (exact room positions) + tileProcessor (corridor graph)
 *   Image → tileProcessor with cols×rows overlapping tiles (default 3×4)
 *
 * The tiled approach is always used because hospital floor plans are too large
 * for a single GPT-4 Vision call to read room labels accurately at full scale.
 *
 * @param {{ imageUrl: string, venueName?: string, floorName?: string,
 *            cols?: number, rows?: number }} params
 *   imageUrl — Cloudinary URL. For PDFs, Cloudinary serves the first page as
 *              JPEG when you append ?page=1 or change the extension to .jpg.
 *              Pass the raw PDF URL separately as pdfUrl for text extraction.
 *   pdfUrl   — Optional. If provided, text is extracted from the PDF first and
 *              used as coordinate hints for the tile vision calls.
 */
export async function extractFloorPlanTiled({
  imageUrl,
  pdfUrl = null,
  venueName,
  floorName,
  cols = 3,
  rows = 4,
}) {
  // Step 1 — if we have the PDF, pull precise room text positions from it.
  let knownRooms = [];
  if (pdfUrl) {
    try {
      knownRooms = await extractTextHintsFromPdf(pdfUrl);
    } catch (err) {
      // Text extraction failing is non-fatal — vision still works without hints.
      console.warn('PDF text extraction failed, continuing without hints:', err.message);
    }
  }

  // Step 2 — tile-based vision extraction.
  const { nodes, edges } = await processInTiles(imageUrl, {
    cols,
    rows,
    venueName,
    floorName,
    knownRooms, // [0..1] normalised; tileProcessor converts to [0..100] internally
  });

  // Step 3 — derive locations list from "room" nodes (type = 'room').
  // knownRooms from PDF text extraction are also merged in here so we don't
  // lose rooms that appear in the PDF text but were missed by vision.
  const locations = buildLocationsList(nodes, knownRooms);

  // Step 4 — estimate floor dimensions from node spread (fallback values).
  const floorDimensions = estimateFloorDimensions(nodes);

  return numberDuplicates({
    floorDimensions,
    locations,
    navigationGraph: { nodes: convertNodeCoords(nodes), edges },
  });
}

/**
 * Simpler single-image extraction — kept for small floor plans or as a fallback.
 * Uses one GPT-4 Vision call on the entire image.
 */
export async function extractFloorPlan({ imageUrl, venueName, floorName }) {
  const openai = getOpenAI();

  const userPrompt = `Analyse this floor plan for "${venueName ?? 'Hospital'}" — ${
    floorName ?? 'Floor'
  }. Return ONLY valid JSON matching the schema in the system message.`;

  const response = await openai.chat.completions.create({
    model: openaiModels.vision,
    messages: [
      { role: 'system', content: SINGLE_IMAGE_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: userPrompt },
          { type: 'image_url', image_url: { url: imageUrl, detail: 'high' } },
        ],
      },
    ],
    response_format: { type: 'json_object' },
    max_tokens: 4096,
    temperature: 0.2,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error('OpenAI returned empty content for floor plan extraction');

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(`OpenAI returned invalid JSON: ${err.message}`);
  }

  const result = extractionResponseSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Extraction response failed validation: ${JSON.stringify(result.error.flatten().fieldErrors)}`,
    );
  }
  return numberDuplicates(result.data);
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Build the flat `locations` array from vision-extracted room nodes,
 * supplemented by PDF-sourced text hints for any rooms the vision missed.
 */
function buildLocationsList(nodes, knownRooms) {
  const locations = nodes
    .filter((n) => n.type === 'room' && n.label)
    .map((n) => ({
      name: n.label,
      type: 'Room',
      x: n.x, // still in [0..100]
      y: n.y,
    }));

  // Add any PDF-derived rooms not already captured by vision (within 3% distance).
  for (const hint of knownRooms) {
    const hintX = hint.x * 100;
    const hintY = hint.y * 100;
    const already = locations.some((l) => Math.hypot(l.x - hintX, l.y - hintY) < 3);
    if (!already) {
      locations.push({ name: hint.text, type: 'Room', x: hintX, y: hintY });
    }
  }

  return locations;
}

/**
 * Nodes from tileProcessor are in [0..100] percentage space.
 * The Zod schema and DB expect [0..100] for locations but [0..1] is the DB
 * storage format — importService.js divides by 100. Keep as-is here.
 */
function convertNodeCoords(nodes) {
  return nodes.map((n) => ({
    id: n.id,
    x: Math.max(0, Math.min(100, n.x)),
    y: Math.max(0, Math.min(100, n.y)),
    type: n.type === 'room' ? 'room' : n.type === 'door' ? 'room_entrance' : 'corridor',
    label: n.label ?? '',
  }));
}

function estimateFloorDimensions(nodes) {
  if (nodes.length === 0) {
    return { estimatedWidthMeters: 50, estimatedHeightMeters: 80, confidence: 'low' };
  }
  // Rough heuristic: assume [0..100]% ≈ [0..100m] for a large hospital.
  // Admins can correct this in the floor plan settings.
  const xVals = nodes.map((n) => n.x);
  const yVals = nodes.map((n) => n.y);
  const spreadX = Math.max(...xVals) - Math.min(...xVals);
  const spreadY = Math.max(...yVals) - Math.min(...yVals);
  return {
    estimatedWidthMeters: Math.max(10, spreadX),
    estimatedHeightMeters: Math.max(10, spreadY),
    confidence: 'low',
  };
}

/**
 * If the AI returned multiple locations with the same name, append " 1", " 2"
 * suffixes so downstream code never inserts duplicate names.
 */
function numberDuplicates(data) {
  const counts = new Map();
  for (const loc of data.locations) counts.set(loc.name, (counts.get(loc.name) ?? 0) + 1);

  const seen = new Map();
  const renamed = data.locations.map((loc) => {
    if ((counts.get(loc.name) ?? 0) <= 1) return loc;
    const n = (seen.get(loc.name) ?? 0) + 1;
    seen.set(loc.name, n);
    return { ...loc, name: `${loc.name} ${n}` };
  });

  return { ...data, locations: renamed };
}
