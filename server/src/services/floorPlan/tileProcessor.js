import axios from 'axios';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getOpenAI, openaiModels } from '../../config/openai.js';
import { logger } from '../../utils/logger.js';

// Each tile overlaps its neighbours by this fraction on every side it shares.
// 12% ensures corridor features near tile boundaries appear in both adjacent
// tiles, so the resulting graph stays connected after stitching.
const OVERLAP = 0.12;

// Two nodes closer than this (in [0..100] global space) are treated as the
// same physical point and merged. Chosen to be larger than GPT coordinate
// jitter (~1–2 units) but smaller than the minimum meaningful room separation.
const DEDUP_THRESHOLD = 2.5;

/**
 * Download `imageUrl`, slice into an overlapping cols×rows tile grid, run
 * GPT-4 Vision on every tile, and return a stitched navigation graph with
 * global [0..100] coordinates.
 *
 * @param {string} imageUrl  Publicly accessible URL (Cloudinary, etc.)
 * @param {{ cols?: number, rows?: number, venueName?: string, floorName?: string,
 *            knownRooms?: Array<{ text: string, x: number, y: number }> }} options
 *   knownRooms: output of pdfTextExtractor — [0..1] normalised, will be converted.
 * @returns {Promise<{ nodes: Node[], edges: Edge[] }>}
 */
export async function processInTiles(imageUrl, options = {}) {
  const { cols = 3, rows = 4, venueName, floorName, knownRooms = [] } = options;

  const imgBuffer = await download(imageUrl);
  const img = await loadImage(imgBuffer);
  const W = img.width;
  const H = img.height;

  // Convert knownRooms from [0..1] normalised to [0..100] percentage space.
  const knownRoomsPct = knownRooms.map((r) => ({ text: r.text, x: r.x * 100, y: r.y * 100 }));

  const allNodes = [];
  const allEdges = [];
  let nodeSeq = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // ── Compute pixel bounds with overlap ────────────────────────────────
      const baseW = W / cols;
      const baseH = H / rows;

      const overlapPxX = baseW * OVERLAP;
      const overlapPxY = baseH * OVERLAP;

      const px = Math.max(0, c * baseW - overlapPxX);
      const py = Math.max(0, r * baseH - overlapPxY);
      const pw = Math.min(W - px, baseW + (c > 0 ? overlapPxX : 0) + (c < cols - 1 ? overlapPxX : 0));
      const ph = Math.min(H - py, baseH + (r > 0 ? overlapPxY : 0) + (r < rows - 1 ? overlapPxY : 0));

      // Global [0..100] range this tile covers (percentage space).
      const gx0 = (px / W) * 100;
      const gy0 = (py / H) * 100;
      const gx1 = ((px + pw) / W) * 100;
      const gy1 = ((py + ph) / H) * 100;

      // ── Render tile to JPEG base64 ────────────────────────────────────────
      const canvas = createCanvas(pw, ph);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, px, py, pw, ph, 0, 0, pw, ph);
      const base64 = canvas.toBuffer('image/jpeg').toString('base64');

      // ── Which known rooms fall inside this tile? ──────────────────────────
      const tileRooms = knownRoomsPct.filter(
        (room) => room.x >= gx0 - 1 && room.x <= gx1 + 1 && room.y >= gy0 - 1 && room.y <= gy1 + 1,
      );

      // ── Call GPT-4 Vision for this tile ───────────────────────────────────
      logger.debug({ r, c, tileRooms: tileRooms.length }, 'processing tile');
      let tileResult = { nodes: [], edges: [] };
      try {
        tileResult = await callVisionForTile(base64, {
          r,
          c,
          rows,
          cols,
          tileRooms,
          venueName,
          floorName,
        });
      } catch (err) {
        logger.warn({ err, r, c }, 'tile vision call failed — skipping tile');
      }

      // ── Convert tile-local [0..100] → global [0..100] ────────────────────
      // local 0 maps to gx0, local 100 maps to gx1 (and same for y).
      const toGlobal = (lx, ly) => ({
        x: gx0 + (lx / 100) * (gx1 - gx0),
        y: gy0 + (ly / 100) * (gy1 - gy0),
      });

      const localToGlobalId = {};
      for (const node of tileResult.nodes) {
        const { x, y } = toGlobal(node.x ?? 50, node.y ?? 50);
        const gid = `n${nodeSeq++}`;
        localToGlobalId[node.id] = gid;
        allNodes.push({
          id: gid,
          type: node.type ?? 'junction',
          label: node.label ?? '',
          x,
          y,
        });
      }

      for (const edge of tileResult.edges) {
        const fromGid = localToGlobalId[edge.fromId];
        const toGid = localToGlobalId[edge.toId];
        if (fromGid && toGid) {
          allEdges.push({
            fromId: fromGid,
            toId: toGid,
            distance: edge.distance ?? 5,
            pathType: edge.pathType ?? 'walk',
          });
        }
      }
    }
  }

  // ── Stitch: deduplicate nodes and remap edges ─────────────────────────────
  const { nodes, mergeMap } = deduplicateNodes(allNodes);
  const edges = deduplicateEdges(allEdges, mergeMap);

  logger.info(
    { rawNodes: allNodes.length, finalNodes: nodes.length, edges: edges.length },
    'tile stitching complete',
  );

  return { nodes, edges };
}

// ── GPT-4 Vision call per tile ──────────────────────────────────────────────

async function callVisionForTile(base64Jpeg, { r, c, rows, cols, tileRooms, venueName, floorName }) {
  const openai = getOpenAI();

  const roomHint =
    tileRooms.length > 0
      ? `The following rooms are known to exist in this section (use these exact names):\n${tileRooms
          .map((rm) => `  • "${rm.text}"`)
          .join('\n')}`
      : 'No pre-extracted room names for this section — read all visible labels.';

  const prompt = `You are processing section (row ${r + 1} of ${rows}, column ${c + 1} of ${cols}) of a hospital floor plan for "${venueName ?? 'Hospital'}" — ${floorName ?? 'Floor'}.

${roomHint}

Your job: extract a CORRIDOR SKELETON navigation graph for THIS SECTION ONLY.

─── THREE NODE TYPES ───────────────────────────────────────────────────────────
• "room"     — a named destination (ward, OPD, dept, toilet, stairs, lift, etc.)
• "door"     — the corridor-side entry to a room (place it at the corridor opening,
               NOT inside the room). Every room must have exactly one door node.
• "junction" — any corridor intersection, T-junction, 4-way cross, or corner turn.
               Add one wherever the walking direction changes significantly.

─── EDGE RULES (CRITICAL) ──────────────────────────────────────────────────────
1. NEVER draw an edge that passes through a wall, another room, or any solid area.
2. Every edge must lie entirely within the open corridor (the white/unoccupied space).
3. Room  →  Door  :  very short (0.3–1 m), straight from room centre to corridor opening.
4. Door  →  Junction  :  along the corridor, straight segment.
5. Junction  →  Junction  :  along the corridor only, no shortcuts through rooms.
6. Maximum edge length: 15 m. If a corridor is longer, add intermediate junction nodes.
7. Every room must be reachable from every junction in this section via the graph.

─── COORDINATES ────────────────────────────────────────────────────────────────
Use percentages 0–100 relative to THIS TILE IMAGE (not the full floor plan).
x=0 is the LEFT edge of this tile, x=100 is the RIGHT edge.
y=0 is the TOP  edge of this tile, y=100 is the BOTTOM edge.

─── OUTPUT (JSON ONLY, no prose) ───────────────────────────────────────────────
{
  "nodes": [
    { "id": "<unique string>", "type": "room"|"door"|"junction", "x": 0-100, "y": 0-100, "label": "<name or empty>" }
  ],
  "edges": [
    { "fromId": "<id>", "toId": "<id>", "distance": <metres>, "pathType": "walk"|"lift"|"stairs" }
  ]
}`;

  const response = await openai.chat.completions.create({
    model: openaiModels.vision,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${base64Jpeg}`, detail: 'high' },
          },
        ],
      },
    ],
    response_format: { type: 'json_object' },
    max_tokens: 3000,
    temperature: 0.1,
  });

  const content = response.choices[0]?.message?.content ?? '{}';
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return { nodes: [], edges: [] };
  }

  return {
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
  };
}

// ── Deduplication helpers ────────────────────────────────────────────────────

const NODE_PRIORITY = { room: 0, door: 1, junction: 2 };

function deduplicateNodes(nodes) {
  const unique = [];
  const mergeMap = {}; // original id → kept id

  for (const node of nodes) {
    const dup = unique.find(
      (u) => Math.hypot(u.x - node.x, u.y - node.y) < DEDUP_THRESHOLD,
    );

    if (dup) {
      mergeMap[node.id] = dup.id;
      // Upgrade type if the incoming node has higher priority (room > door > junction).
      const inPriority = NODE_PRIORITY[node.type] ?? 3;
      const dupPriority = NODE_PRIORITY[dup.type] ?? 3;
      if (inPriority < dupPriority) {
        dup.type = node.type;
        if (node.label) dup.label = node.label;
      } else if (!dup.label && node.label) {
        dup.label = node.label;
      }
    } else {
      mergeMap[node.id] = node.id;
      unique.push({ ...node });
    }
  }

  return { nodes: unique, mergeMap };
}

function deduplicateEdges(edges, mergeMap) {
  const seen = new Set();
  return edges
    .map((e) => ({
      ...e,
      fromId: mergeMap[e.fromId] ?? e.fromId,
      toId: mergeMap[e.toId] ?? e.toId,
    }))
    .filter((e) => {
      if (e.fromId === e.toId) return false;
      const key = [e.fromId, e.toId].sort().join('↔');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// ── Utility ──────────────────────────────────────────────────────────────────

async function download(url) {
  const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30_000 });
  return Buffer.from(res.data);
}
