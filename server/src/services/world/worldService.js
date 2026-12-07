// Real surroundings of a venue for the game-style "3D City" view: building
// footprints (+ floors), roads, lawns / grounds / parking / water areas and
// trees from OpenStreetMap (© OpenStreetMap contributors, ODbL).
//
// Overpass is a free, shared, often-busy service, so the result is cached in
// destinofy.world.json at the project root (one entry per venue) and patients
// never wait on it. The cache refreshes when the venue moves or ?refresh=1.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { isEventTenantSlug } from '@destinofy/shared';
import { Venue } from '../../models/Venue.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Tenant } from '../../models/Tenant.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';

export const WORLD_CACHE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../destinofy.world.json',
);
const RADIUS_M = 550;
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const inFlight = new Map();

export async function getVenueWorld(venueId, { refresh = false } = {}) {
  if (!Types.ObjectId.isValid(venueId)) throw HttpError.badRequest('Invalid venue');
  const venue = await Venue.findById(venueId).select('lat lng').lean();
  if (!venue) throw HttpError.notFound('Venue not found');
  if (venue.lat == null || venue.lng == null) throw HttpError.notFound('Venue has no map location yet');

  const cache = readCache();
  const hit = cache[venueId];
  if (hit && !refresh && near(hit.center, venue) && hit.radiusM === RADIUS_M) return hit;

  if (!inFlight.has(venueId)) {
    inFlight.set(
      venueId,
      buildWorld({ lat: venue.lat, lng: venue.lng })
        .then((world) => {
          const c = readCache();
          c[venueId] = world;
          writeCache(c);
          return world;
        })
        .finally(() => inFlight.delete(venueId)),
    );
  }
  try {
    return await inFlight.get(venueId);
  } catch (err) {
    if (hit) return hit; // stale beats nothing
    throw err;
  }
}

// The surroundings of one floor plan placed on the map: everything inside the
// plan's square, for the 3D view of just that map. Cached per floor; the
// cache refreshes when the plan is moved or resized.
export async function getFloorWorld(venueId, floorId, { refresh = false } = {}) {
  if (!Types.ObjectId.isValid(venueId) || !Types.ObjectId.isValid(floorId)) throw HttpError.badRequest('Invalid floor');
  const floor = await Floor.findOne({ _id: floorId, venueId }).select('tenantId').lean();
  if (!floor) throw HttpError.notFound('Floor not found');
  const plan = await FloorPlan.findOne({ floorId: floor._id, isCurrent: true })
    .select('geoLat geoLng widthMeters heightMeters planUpHeadingDeg').lean();
  if (!plan || plan.geoLat == null || plan.geoLng == null || !(plan.widthMeters > 0) || !(plan.heightMeters > 0)) {
    throw HttpError.notFound('This floor plan is not placed on the map yet');
  }
  const geo = {
    lat: plan.geoLat, lng: plan.geoLng, widthM: plan.widthMeters, heightM: plan.heightMeters,
    headingDeg: plan.planUpHeadingDeg ?? 0,
  };
  const tenant = await Tenant.findById(floor.tenantId).select('slug').lean();
  const event = isEventTenantSlug(tenant?.slug);

  const key = `floor:${floorId}`;
  const cache = readCache();
  const hit = cache[key];
  const same = hit && JSON.stringify(hit.plan) === JSON.stringify(geo);
  if (same && !refresh) return { ...hit, event };

  if (!inFlight.has(key)) {
    inFlight.set(
      key,
      buildWorld({ lat: geo.lat, lng: geo.lng }, planBbox(geo, 15))
        .then((world) => {
          const c = readCache();
          c[key] = { ...world, plan: geo };
          writeCache(c);
          return c[key];
        })
        .finally(() => inFlight.delete(key)),
    );
  }
  try {
    return { ...(await inFlight.get(key)), event };
  } catch (err) {
    if (hit) return { ...hit, event };
    throw err;
  }
}

/** south,west,north,east around the (possibly rotated) plan, padded by padM. */
function planBbox(p, padM) {
  const M = 111_320;
  const h = (p.headingDeg * Math.PI) / 180;
  const lats = [], lngs = [];
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const right = (x * p.widthM) / 2 + x * padM;
    const up = (y * p.heightM) / 2 + y * padM;
    const east = right * Math.cos(h) + up * Math.sin(h);
    const north = -right * Math.sin(h) + up * Math.cos(h);
    lats.push(p.lat + north / M);
    lngs.push(p.lng + east / (M * Math.cos((p.lat * Math.PI) / 180)));
  }
  return `${Math.min(...lats)},${Math.min(...lngs)},${Math.max(...lats)},${Math.max(...lngs)}`;
}

async function buildWorld(center, bbox = null) {
  const a = bbox ?? `around:${RADIUS_M},${center.lat},${center.lng}`;
  const query = `[out:json][timeout:90];(
    way(${a})["building"];
    way(${a})["highway"];
    way(${a})["landuse"~"^(grass|meadow|recreation_ground|village_green|forest|orchard|farmland|construction)$"];
    way(${a})["leisure"~"^(park|garden|pitch|playground|stadium|track|sports_centre)$"];
    way(${a})["amenity"="parking"];
    way(${a})["natural"~"^(water|wood|scrub|grassland)$"];
    node(${a})["natural"="tree"];
    node(${a})["amenity"="place_of_worship"];
    way(${a})["amenity"="place_of_worship"];
  );out tags geom;`;
  const json = await overpass(query);
  const world = {
    center: { lat: center.lat, lng: center.lng },
    radiusM: RADIUS_M,
    fetchedAt: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors',
    buildings: [],
    roads: [],
    areas: [],
    trees: [],
    shrines: [],
  };
  for (const el of json.elements ?? []) {
    const t = el.tags ?? {};
    if (el.type === 'node') {
      if (t.natural === 'tree') world.trees.push([r6(el.lon), r6(el.lat)]);
      else if (t.amenity === 'place_of_worship') world.shrines.push({ name: t.name || undefined, at: [r6(el.lon), r6(el.lat)] });
      continue;
    }
    const pts = (el.geometry ?? []).map((p) => [r6(p.lon), r6(p.lat)]);
    if (pts.length < 2) continue;
    if (t.building && pts.length >= 4) {
      world.buildings.push({
        id: el.id,
        name: t.name || undefined,
        kind: t.amenity === 'place_of_worship' || ['temple', 'shrine'].includes(t.building) || t.religion === 'hindu' ? 'temple'
          : t.amenity === 'hospital' || t.building === 'hospital' ? 'hospital'
          : t.building,
        levels: num(t['building:levels']),
        height: num(t.height),
        outline: openRing(pts),
      });
    } else if (t.highway) {
      world.roads.push({ id: el.id, type: t.highway, name: t.name || undefined, lanes: num(t.lanes), path: pts });
    } else if (pts.length >= 4) {
      const type = areaType(t);
      if (type) world.areas.push({ id: el.id, type, name: t.name || undefined, sport: t.sport || undefined, outline: openRing(pts) });
    }
  }
  logger.info(
    { buildings: world.buildings.length, roads: world.roads.length, areas: world.areas.length, trees: world.trees.length },
    'built 3D city world from OpenStreetMap',
  );
  return world;
}

function areaType(t) {
  if (t.natural === 'water') return 'water';
  if (t.amenity === 'parking') return 'parking';
  if (t.leisure === 'pitch' || t.leisure === 'stadium' || t.leisure === 'track') return 'pitch';
  if (t.leisure === 'playground') return 'playground';
  if (t.landuse === 'forest' || t.natural === 'wood' || t.landuse === 'orchard') return 'wood';
  if (t.landuse === 'farmland') return 'farmland';
  if (t.landuse === 'construction') return 'construction';
  return 'grass'; // park, garden, grass, meadow, recreation ground…
}

async function overpass(query) {
  let last = '';
  for (const url of OVERPASS_URLS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 5000));
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': 'DestinofyAI/1.0 (indoor navigation; contact destinofyai@gmail.com)' },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(100_000),
        });
        if (!res.ok) {
          last = `status ${res.status}`;
          continue;
        }
        const json = await res.json();
        if (json.remark && /error|timeout|limit/i.test(json.remark)) {
          last = json.remark;
          continue;
        }
        return json;
      } catch (err) {
        last = err.message;
      }
    }
  }
  throw HttpError.server(`OpenStreetMap is busy (${last}) — the 3D city will load once it answers`);
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(WORLD_CACHE_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function writeCache(cache) {
  const tmp = `${WORLD_CACHE_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cache));
  fs.renameSync(tmp, WORLD_CACHE_PATH);
}

const near = (a, b) => Math.abs(a.lat - b.lat) < 0.0005 && Math.abs(a.lng - b.lng) < 0.0005;
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const num = (v) => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) && n > 0 ? n : undefined;
};
function openRing(pts) {
  const [a, b] = [pts[0], pts[pts.length - 1]];
  return a[0] === b[0] && a[1] === b[1] ? pts.slice(0, -1) : pts;
}
