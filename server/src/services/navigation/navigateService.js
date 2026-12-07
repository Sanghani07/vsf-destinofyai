import { Types } from 'mongoose';
import { destinationLocationTypes } from '@destinofy/shared';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Venue } from '../../models/Venue.js';
import { QueryLog } from '../../models/QueryLog.js';
import { QueryStats } from '../../models/QueryStats.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { findPath, toPathfinderEdge, toPathfinderLocation } from './pathfinder.js';
import { withMeasuredLengths } from './edgeLength.js';
import { resolveIntent } from './intentResolver.js';
import { renderRoute } from './instructionRenderer.js';

// The patient-facing nav pipeline:
//   from-location → resolve intent → Dijkstra → render → log → respond.
//
// No auth — callers reach this through a per-IP rate limiter at the route
// layer. We never trust `tenantId` from the request body; it's derived from
// `fromLocationId` (which is a real Mongo `_id` we look up).
export async function navigate(input) {
  if (!Types.ObjectId.isValid(input.fromLocationId)) {
    throw HttpError.badRequest('Invalid origin location');
  }
  const from = await Location.findById(input.fromLocationId).lean();
  if (!from) throw HttpError.notFound('Origin location not found');

  const tenantId = String(from.tenantId);
  const venueId = String(from.venueId);

  // Resolve query → destination location id.
  const resolved = await resolveIntent({ tenantId, venueId, query: input.query });

  if (!resolved) {
    void QueryLog.create({
      tenantId: from.tenantId,
      venueId: from.venueId,
      source: input.meta.source ?? 'web',
      query: input.query,
      language: input.language,
      fromLocationId: from._id,
      resolved: false,
      resolution: 'unresolved',
      sessionId: input.meta.sessionId,
      ip: input.meta.ip,
      userAgent: input.meta.userAgent,
    }).catch((err) => logger.warn({ err }, 'failed to log unresolved query'));

    void QueryStats.findOneAndUpdate(
      { tenantId: from.tenantId, venueId: from.venueId },
      { $inc: { totalQueries: 1, totalUnresolved: 1 } },
      { upsert: true },
    ).catch((err) => logger.warn({ err }, 'failed to update query stats'));

    throw HttpError.notFound(
      "I couldn't find that destination. Try a department name or pick from the list.",
    );
  }

  const to = await Location.findOne({
    _id: resolved.locationId,
    tenantId: from.tenantId,
  }).lean();
  if (!to) throw HttpError.notFound('Destination unavailable');

  // Load the venue graph + floors + current plans in parallel.
  const [locations, edges, floors, plans] = await Promise.all([
    Location.find({ tenantId: from.tenantId, venueId: from.venueId }).lean(),
    NavigationEdge.find({ tenantId: from.tenantId, venueId: from.venueId }).lean(),
    Floor.find({ tenantId: from.tenantId, venueId: from.venueId }).lean(),
    FloorPlan.find({
      tenantId: from.tenantId,
      venueId: from.venueId,
      isCurrent: true,
    })
      .select('floorId fileUrl widthMeters heightMeters planUpHeadingDeg geoLat geoLng')
      .lean(),
  ]);

  // Corridor lengths measured on the plan (stored ones are editor placeholders).
  const pfLocations = locations.map(toPathfinderLocation);
  const plansByFloor = new Map(plans.map((p) => [String(p.floorId), p]));
  const path = findPath({
    locations: pfLocations,
    edges: withMeasuredLengths(edges.map(toPathfinderEdge), new Map(pfLocations.map((l) => [l.id, l])), plansByFloor),
    fromLocationId: input.fromLocationId,
    toLocationId: String(to._id),
    accessibleOnly: input.accessible,
  });
  if (!path) {
    throw HttpError.unprocessable(
      "There's no path to that destination from your current location.",
      'NO_PATH',
    );
  }

  const locationsById = new Map(locations.map((l) => [String(l._id), l]));
  const floorsById = new Map(floors.map((f) => [String(f._id), f]));

  const rendered = await renderRoute({
    tenantId,
    venueId,
    language: input.language,
    accessible: input.accessible,
    fromLocation: from,
    toLocation: to,
    path,
    locationsById,
    floorsById,
  });

  // Best-effort write — never block the response on this.
  void QueryLog.create({
    tenantId: from.tenantId,
    venueId: from.venueId,
    source: input.meta.source ?? 'web',
    query: input.query,
    language: input.language,
    fromLocationId: from._id,
    destinationLocationId: to._id,
    resolved: true,
    resolution: resolved.resolution,
    sessionId: input.meta.sessionId,
    ip: input.meta.ip,
    userAgent: input.meta.userAgent,
    distanceM: rendered.totalDistanceM,
    cached: rendered.cached,
  }).catch((err) => logger.warn({ err }, 'failed to log resolved query'));

  void QueryStats.findOneAndUpdate(
    { tenantId: from.tenantId, venueId: from.venueId },
    { $inc: { totalQueries: 1, totalResolved: 1 } },
    { upsert: true },
  ).catch((err) => logger.warn({ err }, 'failed to update query stats'));

  // Stitch waypoint geometry + per-floor plan metadata onto the response so
  // the patient frontend can render the route in one round-trip.
  const waypoints = path.nodeIds
    .map((id) => locationsById.get(id))
    .filter(Boolean)
    .map((l) => ({
      locationId: String(l._id),
      name: l.name,
      type: l.type,
      x: l.x,
      y: l.y,
      floorId: String(l.floorId),
    }));

  const planByFloor = new Map(plans.map((p) => [String(p.floorId), p]));
  const seen = new Set();
  const orderedFloorIds = rendered.floorSequence.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const routeFloors = orderedFloorIds
    .map((id) => floorsById.get(id))
    .filter(Boolean)
    .map((f) => {
      const plan = planByFloor.get(String(f._id));
      return {
        id: String(f._id),
        name: f.name,
        order: f.order,
        mapStyle: f.mapStyle ?? 'dark',
        ...(plan?.fileUrl ? { planUrl: plan.fileUrl } : {}),
        ...(plan?.widthMeters != null ? { widthMeters: plan.widthMeters } : {}),
        ...(plan?.heightMeters != null ? { heightMeters: plan.heightMeters } : {}),
        ...(plan?.planUpHeadingDeg != null ? { planUpHeadingDeg: plan.planUpHeadingDeg } : {}),
        ...(plan?.geoLat != null && plan?.geoLng != null
          ? { geoLat: plan.geoLat, geoLng: plan.geoLng }
          : {}),
      };
    });

  return {
    route: {
      fromLocationId: String(from._id),
      toLocationId: String(to._id),
      language: input.language,
      steps: rendered.steps,
      totalDistanceM: rendered.totalDistanceM,
      estimatedMinutes: rendered.estimatedMinutes,
      floorSequence: rendered.floorSequence,
      waypoints,
      floors: routeFloors,
      cached: rendered.cached,
    },
    destination: {
      id: String(to._id),
      name: to.name,
      type: to.type,
      floorId: String(to.floorId),
      photos: (to.photos ?? []).map((p) => ({ publicId: p.publicId, fileUrl: p.fileUrl })),
    },
  };
}

// Public venue card — name, address and Google Maps location for the
// patient's outdoor map / satellite / 360° views. No tenant data leaks.
export async function getPublicVenue(venueId) {
  if (!Types.ObjectId.isValid(venueId)) throw HttpError.badRequest('Invalid venue');
  const venue = await Venue.findById(venueId).select('name address lat lng campusFeatures').lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  return {
    id: String(venue._id),
    name: venue.name,
    address: venue.address ?? '',
    lat: venue.lat ?? null,
    lng: venue.lng ?? null,
    campusFeatures: venue.campusFeatures ?? [],
  };
}

// Public destinations list — used by the patient autocomplete.
// Returns approved, patient-discoverable locations only.
export async function listPublicDestinations(venueId) {
  if (!Types.ObjectId.isValid(venueId)) throw HttpError.badRequest('Invalid venue');
  const venue = new Types.ObjectId(venueId);
  const docs = await Location.find({
    venueId: venue,
    type: { $in: [...destinationLocationTypes] },
  })
    .select('_id name type aliases floorId x y')
    .sort({ name: 1 })
    .lean();
  return docs.map((d) => ({
    id: String(d._id),
    name: d.name,
    type: d.type,
    floorId: String(d.floorId),
    // Normalised plan coords — lets "Select your room" place the patient correctly.
    x: d.x,
    y: d.y,
    aliases: d.aliases ?? [],
  }));
}

/**
 * Returns all locations and walkable edges on a single floor — used by the
 * patient map to render the full grey corridor network behind the blue route.
 * No auth: derives tenantId from the venue record.
 */
export async function getFloorGraph(venueId, floorId) {
  if (!Types.ObjectId.isValid(venueId) || !Types.ObjectId.isValid(floorId)) {
    throw HttpError.badRequest('Invalid venue or floor id');
  }
  const venue = await Venue.findById(venueId).select('tenantId').lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  const tenantId = venue.tenantId;

  const [locations, allEdges] = await Promise.all([
    Location.find({ tenantId, venueId, floorId, isDeleted: false })
      .select('name type x y photos')
      .lean(),
    NavigationEdge.find({ tenantId, venueId, isDeleted: false })
      .select('fromLocationId toLocationId type bidirectional')
      .lean(),
  ]);

  const locIdSet = new Set(locations.map((l) => String(l._id)));
  const edges = allEdges.filter(
    (e) => locIdSet.has(String(e.fromLocationId)) && locIdSet.has(String(e.toLocationId)),
  );

  return {
    locations: locations.map((l) => ({
      id: String(l._id),
      name: l.name,
      type: l.type,
      x: l.x,
      y: l.y,
      photos: (l.photos ?? []).map((p) => ({ publicId: p.publicId, fileUrl: p.fileUrl })),
    })),
    edges: edges.map((e) => ({
      id: String(e._id),
      fromLocationId: String(e.fromLocationId),
      toLocationId: String(e.toLocationId),
      type: e.type,
      bidirectional: e.bidirectional,
    })),
  };
}

// Location type → vector room kind, for rooms the drawing left unnamed.
const KIND_BY_LOCATION_TYPE = {
  Lift: 'lift',
  Stairs: 'stairs',
  Ramp: 'stairs',
  Restroom: 'restroom',
};

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Clean vector map of a floor (imported from the CAD drawing with
 * scripts/importVectorMap.js), for the patient map. 404 when the hospital
 * hasn't imported one. No auth: derives tenantId from the venue record.
 *
 * v1 maps (rooms[] in plan fractions): rooms the drawing left unnamed take
 * the name and kind of the admin's location inside them (e.g. a "Lift" node
 * → kind "lift"). Corridors never do — a corridor node inside a corridor
 * polygon would otherwise label the whole corridor.
 */
export async function getFloorVectorMap(venueId, floorId) {
  if (!Types.ObjectId.isValid(venueId) || !Types.ObjectId.isValid(floorId)) {
    throw HttpError.badRequest('Invalid venue or floor id');
  }
  const venue = await Venue.findById(venueId).select('tenantId').lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  const tenantId = venue.tenantId;

  const plan = await FloorPlan.findOne({ tenantId, venueId, floorId, isCurrent: true })
    .select('vectorMap')
    .lean();
  const vectorMap = plan?.vectorMap;
  if (!vectorMap) throw HttpError.notFound('No vector map for this floor');

  if (!Array.isArray(vectorMap.rooms)) return { vectorMap };

  const locations = await Location.find({ tenantId, venueId, floorId })
    .select('name type x y')
    .lean();
  const rooms = vectorMap.rooms.map((room) => {
    if (room.name || room.kind === 'corridor' || !Array.isArray(room.poly)) return room;
    const [lx, ly] = room.labelAt ?? [0, 0];
    const inside = locations
      .filter((l) => l.type !== 'Junction' && pointInPolygon(l.x, l.y, room.poly))
      .sort((p, q) => Math.hypot(p.x - lx, p.y - ly) - Math.hypot(q.x - lx, q.y - ly));
    const loc = inside[0];
    if (!loc) return room;
    return { ...room, name: loc.name, kind: KIND_BY_LOCATION_TYPE[loc.type] ?? (room.kind === 'space' ? 'room' : room.kind) };
  });
  return { vectorMap: { ...vectorMap, rooms } };
}
