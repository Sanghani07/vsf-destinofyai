import { Types } from 'mongoose';
import { z } from 'zod';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { HttpError } from '../../utils/httpError.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';

function toObjectId(id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.badRequest('Invalid id');
  return new Types.ObjectId(id);
}

const extractedSchema = z.object({
  locations: z
    .array(
      z.object({
        name: z.string().min(1),
        type: z.enum([
          'Room',
          'Department',
          'Service',
          'Doctor',
          'Entrance',
          'Lift',
          'Stairs',
          'Ramp',
          'Junction',
          'Restroom',
          'Other',
        ]),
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
            type: z.string().optional(),
            label: z.string().optional(),
          }),
        )
        .default([]),
      edges: z
        .array(
          z.object({
            fromId: z.string().min(1),
            toId: z.string().min(1),
            distance: z.number().nonnegative().default(0),
            direction: z.string().optional(),
            pathType: z.enum(['walk', 'lift', 'stairs', 'ramp']).default('walk'),
          }),
        )
        .default([]),
    })
    .default({ nodes: [], edges: [] }),
});

// Imports the AI-extracted graph for a floor plan into the relational
// Location + NavigationEdge collections. Idempotent: running twice does
// nothing the second time (we detect by checking for existing locations
// tagged with this floorPlanId).
//
// - Each extracted "location" becomes a Location record (status: pending,
//   isAIExtracted: true). Coordinates are normalised from 0-100% to 0-1.
// - Each extracted node that is *not* a room_entrance also becomes a
//   Location of type Junction so edges still reach somewhere.
// - Edges in the extracted graph reference node ids; we map those to the
//   corresponding Location ids before inserting.
export async function importExtractedGraph(tenantId, floorPlanId) {
  const tenant = toObjectId(tenantId);
  const planId = toObjectId(floorPlanId);

  const plan = await FloorPlan.findOne({ _id: planId, tenantId: tenant }).lean();
  if (!plan) throw HttpError.notFound('Floor plan not found');

  const already = await Location.exists({ tenantId: tenant, floorPlanId: planId });
  if (already) return { importedLocations: 0, importedEdges: 0, alreadyImported: true };

  const parsed = extractedSchema.safeParse(plan.navigationGraph);
  if (!parsed.success) {
    throw HttpError.badRequest(
      'Floor plan has no extracted graph yet — wait for AI extraction to finish',
    );
  }
  const data = parsed.data;

  // 1. Insert "location" records (the room labels the AI extracted).
  const locationDocs = data.locations.map((loc) => ({
    tenantId: tenant,
    venueId: plan.venueId,
    floorId: plan.floorId,
    floorPlanId: planId,
    name: loc.name,
    type: loc.type,
    aliases: [],
    status: 'pending',
    isAIExtracted: true,
    x: loc.x / 100,
    y: loc.y / 100,
  }));

  const insertedLocations = locationDocs.length
    ? await Location.insertMany(locationDocs, { ordered: false })
    : [];

  // 2. Insert junction Location records for every graph node that isn't
  //    already a room (corridors, intersections, lifts, stairs).
  //    These give the pathfinder reachable waypoints.
  const nodes = data.navigationGraph.nodes;
  const nodeRecords = [];
  for (const n of nodes) {
    if (n.type === 'room_entrance') continue;
    const inferredType =
      n.type === 'lift' ? 'Lift' : n.type === 'stairs' ? 'Stairs' : 'Junction';
    nodeRecords.push({
      tempId: n.id,
      doc: {
        tenantId: tenant,
        venueId: plan.venueId,
        floorId: plan.floorId,
        floorPlanId: planId,
        name: n.label ?? `${inferredType} ${n.id}`,
        type: inferredType,
        aliases: [],
        status: 'pending',
        isAIExtracted: true,
        x: n.x / 100,
        y: n.y / 100,
      },
    });
  }
  const insertedNodes = nodeRecords.length
    ? await Location.insertMany(nodeRecords.map((r) => r.doc), { ordered: false })
    : [];

  // 3. Build a lookup from extracted-node-id → real Location._id so we can
  //    rewrite edges.
  const idByTempId = new Map();
  nodeRecords.forEach((r, i) => {
    const inserted = insertedNodes[i];
    if (inserted) idByTempId.set(r.tempId, inserted._id);
  });

  // 4. Insert edges — only those whose endpoints we successfully mapped.
  const edgeDocs = [];
  for (const e of data.navigationGraph.edges) {
    const from = idByTempId.get(e.fromId);
    const to = idByTempId.get(e.toId);
    if (!from || !to || String(from) === String(to)) continue;
    edgeDocs.push({
      tenantId: tenant,
      venueId: plan.venueId,
      fromLocationId: from,
      toLocationId: to,
      type: e.pathType,
      distanceM: e.distance,
      direction: null,
      accessible: e.pathType !== 'stairs',
      bidirectional: true,
    });
  }

  const insertedEdges = edgeDocs.length
    ? await NavigationEdge.insertMany(edgeDocs, { ordered: false })
    : [];

  invalidateInstructionCache(tenantId, String(plan.venueId));

  return {
    importedLocations: insertedLocations.length + insertedNodes.length,
    importedEdges: insertedEdges.length,
    alreadyImported: false,
  };
}
