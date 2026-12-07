// "Floor plan from a Google Maps link": the admin pastes a Google Maps link,
// we read the location out of it, stitch a map image of the area around it
// and register that image as the floor plan — already placed on the map at
// its real size (north up). The admin then draws paths and names places on
// it in the graph editor.
//
// The image itself comes from open map services, not from Google: Google's
// terms don't allow saving its map imagery. Satellite: Esri World Imagery.
// Street map: OpenStreetMap. Both are credited on the image.

import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';
import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { Tenant } from '../../models/Tenant.js';
import { isEventTenantSlug } from '@destinofy/shared';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { registerFloorPlan, updateFloorPlanMeta } from './floorPlanService.js';
import { createQrCode } from '../navigation/qrService.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';
import { buildNetwork, buildPlaces, fetchOsmArea, makeFrame, parseFeatures, renderDrawnMap } from './osmMapBuilder.js';

const UPLOADS_DIR = path.join(process.cwd(), 'public/uploads');
const TILE = 256;
const MAX_SIDE_PX = 3072; // output image: sharp enough to trace paths on, still quick to load on a phone
const USER_AGENT = 'DestinofyAI-floorplan/1.0 (indoor/campus navigation admin tool)';

export const MAP_STYLES = {
  // Drawn from OpenStreetMap shapes: 3D-style buildings, temple, grounds, trees…
  drawn: { label: 'drawn map', drawn: true },
  satellite: {
    label: 'satellite',
    // Esri has no imagery at zoom 19 in many places (e.g. around Vadodara it
    // returns grey "Map data not yet available" tiles); 18 is covered.
    maxZoom: 18,
    url: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    credit: 'Imagery © Esri, Maxar, Earthstar Geographics',
  },
  street: {
    label: 'street map',
    maxZoom: 19,
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    credit: '© OpenStreetMap contributors',
  },
};

// ---- Reading the location out of a link ---------------------------------

// Only Google Maps addresses are followed — the server never fetches an
// arbitrary URL an admin (or a forged request) hands it.
const GOOGLE_HOST = /^(?:www\.|maps\.)?google\.[a-z.]{2,6}$/i;
const SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'g.co']);

function parseUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

const isGoogleMaps = (u) => GOOGLE_HOST.test(u.hostname) && /^\/maps/.test(u.pathname);
const isShort = (u) => SHORT_HOSTS.has(u.hostname.toLowerCase());

/** Short links (maps.app.goo.gl/…) → the full google.com/maps address. */
async function expandShortLink(u) {
  let current = u;
  for (let hop = 0; hop < 6; hop += 1) {
    if (isGoogleMaps(current)) return current;
    if (!isShort(current) && !GOOGLE_HOST.test(current.hostname)) break;
    let res;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw HttpError.badRequest('Could not open that link. Check your internet connection and try again.');
    }
    const next = res.headers.get('location');
    if (!next || res.status < 300 || res.status >= 400) break;
    const nextUrl = parseUrl(new URL(next, current).href);
    if (!nextUrl) break;
    current = nextUrl;
  }
  throw HttpError.badRequest('That short link did not lead to a Google Maps location.');
}

const validLatLng = (lat, lng) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 85 && Math.abs(lng) <= 180;

/**
 * Centre (and zoom, when the link has one) from a Google Maps address.
 * Handles the forms Google produces:
 *   /maps/place/Name/@lat,lng,17z/data=…!3dLAT!4dLNG   (exact place pin wins)
 *   /maps/@lat,lng,17z     /maps/@lat,lng,800m (satellite)
 *   /maps?q=lat,lng   ?ll=lat,lng   /maps/search/?api=1&query=lat,lng
 */
export function locationFromGoogleUrl(u) {
  const text = decodeURIComponent(u.pathname + u.search + u.hash);
  let zoom = null;
  let center = null;

  const at = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)(z|m))?/);
  if (at) {
    center = { lat: Number(at[1]), lng: Number(at[2]) };
    if (at[4] === 'z') zoom = Number(at[3]);
    // "800m" = metres of view height (satellite links) → approximate zoom.
    if (at[4] === 'm') zoom = Math.log2((156543.03 * 900 * Math.cos((center.lat * Math.PI) / 180)) / Number(at[3]));
  }
  const pin = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (pin) center = { lat: Number(pin[1]), lng: Number(pin[2]) };

  if (!center) {
    for (const key of ['q', 'll', 'query', 'center', 'destination']) {
      const m = (u.searchParams.get(key) ?? '').match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (m) {
        center = { lat: Number(m[1]), lng: Number(m[2]) };
        break;
      }
    }
  }
  if (!center || !validLatLng(center.lat, center.lng)) return null;
  return { ...center, zoom: Number.isFinite(zoom) ? zoom : null };
}

export async function resolveMapLink(raw) {
  // Plain "lat, lng" pasted by hand also works.
  const plain = String(raw).match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (plain && validLatLng(Number(plain[1]), Number(plain[2]))) {
    return { lat: Number(plain[1]), lng: Number(plain[2]), zoom: null };
  }
  const u = parseUrl(raw);
  if (!u) throw HttpError.badRequest('Paste the full link, starting with https://');
  if (!isGoogleMaps(u) && !isShort(u)) {
    throw HttpError.badRequest('This is not a Google Maps link. Open the place in Google Maps and copy its link.');
  }
  const full = isGoogleMaps(u) ? u : await expandShortLink(u);
  const loc = locationFromGoogleUrl(full);
  if (!loc) {
    throw HttpError.badRequest(
      'That link has no map position in it. In Google Maps, move the map to the area you want, then copy the link from the address bar (it contains "@" and two numbers).',
    );
  }
  return loc;
}

// ---- Building the map image ---------------------------------------------

const metresPerPixel = (lat, z) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

function worldPixel(lat, lng, z) {
  const scale = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  };
}

async function fetchTile(style, z, x, y) {
  const res = await fetch(style.url(z, x, y), {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`tile ${z}/${x}/${y}: HTTP ${res.status}`);
  return loadImage(Buffer.from(await res.arrayBuffer()));
}

/** Stitches a north-up square image `areaMeters` wide centred on lat/lng. */
async function renderArea({ lat, lng, areaMeters, style }) {
  // Sharpest zoom whose image of this area still fits MAX_SIDE_PX.
  let z = style.maxZoom;
  while (z > 1 && areaMeters / metresPerPixel(lat, z) > MAX_SIDE_PX) z -= 1;
  const mpp = metresPerPixel(lat, z);
  const side = Math.round(areaMeters / mpp);

  const c = worldPixel(lat, lng, z);
  const left = c.x - side / 2;
  const top = c.y - side / 2;
  const tx0 = Math.floor(left / TILE);
  const ty0 = Math.floor(top / TILE);
  const tx1 = Math.floor((left + side - 1) / TILE);
  const ty1 = Math.floor((top + side - 1) / TILE);

  const canvas = createCanvas(side, side);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e5e7eb';
  ctx.fillRect(0, 0, side, side);

  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty += 1) for (let tx = tx0; tx <= tx1; tx += 1) jobs.push({ tx, ty });
  let failed = 0;
  // A few at a time — these are free shared services.
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(
      jobs.slice(i, i + 4).map(async ({ tx, ty }) => {
        try {
          const img = await fetchTile(style, z, tx, ty);
          ctx.drawImage(img, Math.round(tx * TILE - left), Math.round(ty * TILE - top), TILE, TILE);
        } catch (err) {
          failed += 1;
          logger.warn({ err: String(err) }, 'map tile failed');
        }
      }),
    );
  }
  if (failed > jobs.length / 4) {
    throw HttpError.server('The map service did not answer. Check your internet connection and try again.');
  }

  // Credit line, bottom-right.
  const fontPx = Math.max(12, Math.round(side / 120));
  ctx.font = `${fontPx}px sans-serif`;
  const text = style.credit;
  const w = ctx.measureText(text).width + fontPx;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(side - w, side - fontPx * 1.6, w, fontPx * 1.6);
  ctx.fillStyle = '#111827';
  ctx.fillText(text, side - w + fontPx / 2, side - fontPx * 0.45);

  return { buffer: await canvas.encode('jpeg', 88), sidePx: side, sizeMeters: side * mpp, zoom: z, tiles: jobs.length };
}

// ---- Public entry point -------------------------------------------------

/** Area shown by a Google Maps link at `zoom` on a typical laptop screen. */
const areaFromZoom = (lat, zoom) =>
  Math.min(3000, Math.max(150, Math.round(metresPerPixel(lat, zoom) * 1100)));

export async function createFloorPlanFromMapLink(
  tenantId,
  { floorId, link, areaMeters, style: styleKey, autoBuild = false },
) {
  const style = MAP_STYLES[styleKey] ?? MAP_STYLES.drawn;
  // Check the floor is this organisation's before doing any work.
  const floor = Types.ObjectId.isValid(floorId) ? await Floor.findOne({ _id: floorId, tenantId }).lean() : null;
  if (!floor) throw HttpError.notFound('Floor not found');
  let loc = await resolveMapLink(link);
  let requested = areaMeters ?? (loc.zoom ? areaFromZoom(loc.lat, loc.zoom) : 600);

  // Places are stored as positions on the plan image. If this floor already
  // has places, the new map must cover exactly the same ground as the
  // current one, or every place (and every walking distance) would be off.
  let keptArea = false;
  if (await Location.exists({ tenantId, floorId: floor._id })) {
    const current = await FloorPlan.findOne({ tenantId, floorId: floor._id, isCurrent: true }).lean();
    const square =
      current?.widthMeters && current?.heightMeters && Math.abs(current.widthMeters - current.heightMeters) < 1;
    const northUp = !current?.planUpHeadingDeg || Math.abs(current.planUpHeadingDeg) < 0.01;
    // No plan yet: nothing to line up with, the link decides.
    if (current) {
      if (current.geoLat == null || current.geoLng == null || !square || !northUp) {
        throw HttpError.conflict(
          'This floor already has places on its current plan, and a map from a link would not line up with them. Add the map to a new floor instead.',
        );
      }
      loc = { lat: current.geoLat, lng: current.geoLng, zoom: null };
      requested = current.widthMeters;
      keptArea = true;
    }
  }

  // Map data (buildings, roads, names…) — needed to draw the map and to
  // create places / paths automatically.
  let osm = null;
  // Event workspaces get campus place types (Block, Ground, Gate, Circle…).
  const tenantDoc = await Tenant.findById(tenantId).select('slug').lean();
  const eventTypes = isEventTenantSlug(tenantDoc?.slug);
  const loadOsm = async (area) => {
    const frame = makeFrame(loc.lat, loc.lng, area);
    const F = parseFeatures(await fetchOsmArea(frame), frame);
    return { area, F, places: buildPlaces(F, area, { eventTypes }) };
  };

  let buffer;
  let sizeMeters;
  if (style.drawn) {
    osm = await loadOsm(requested);
    const drawn = renderDrawnMap(osm.F, osm.places, requested);
    buffer = await drawn.canvas.encode('jpeg', 90);
    sizeMeters = requested;
  } else {
    const image = await renderArea({ lat: loc.lat, lng: loc.lng, areaMeters: requested, style });
    buffer = image.buffer;
    sizeMeters = image.sizeMeters;
    if (autoBuild) osm = await loadOsm(sizeMeters);
  }

  const name = `${Date.now()}_${randomBytes(6).toString('hex')}.jpg`;
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOADS_DIR, name), buffer);

  const size = Math.round(sizeMeters * 10) / 10;
  const plan = await registerFloorPlan(tenantId, floorId, {
    publicId: name,
    fileUrl: `${env.PUBLIC_URL}/uploads/${name}`,
    fileName: `Map ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)} (${style.label}, ${Math.round(size)} m).jpg`,
    widthMeters: size,
    heightMeters: size,
  });
  // Centre on the link's location, north up — already placed on the map.
  const placed = await updateFloorPlanMeta(tenantId, plan.id, {
    geoLat: loc.lat,
    geoLng: loc.lng,
    planUpHeadingDeg: 0,
  });

  let auto = null;
  if (keptArea) {
    auto = {
      skipped:
        'This floor already has places, so the new map covers the same area as before to keep them in place, and no places were added.',
    };
  } else if (autoBuild && osm) {
    auto = await createPlacesPathsAndQrs(tenantId, floor, placed.id, osm);
  }

  logger.info(
    { floorId, lat: loc.lat, lng: loc.lng, metres: size, style: styleKey, auto },
    'floor plan created from map link',
  );
  return { floorPlan: placed, auto };
}

/**
 * Places (named, tidied), walking paths and one QR code per place on this
 * floor. Only on a floor without places yet, so nothing the admin made is
 * duplicated or touched.
 */
async function createPlacesPathsAndQrs(tenantId, floor, floorPlanId, { area, F, places }) {
  if (await Location.exists({ tenantId, floorId: floor._id })) {
    return { skipped: 'This floor already has places, so none were added automatically.' };
  }
  if (places.length === 0) return { places: 0, paths: 0, qrCodes: 0, skipped: 'No named places were found in this area.' };

  const net = buildNetwork(F, places, area);
  const norm = (v) => Math.min(1, Math.max(0, v / area));
  const base = { tenantId, venueId: floor.venueId, floorId: floor._id, floorPlanId, status: 'approved', isAIExtracted: true };

  const placeDocs = await Location.insertMany(
    places.map((p) => ({
      ...base,
      name: p.name,
      type: p.type,
      aliases: p.original && p.original.trim() !== p.name ? [p.original.trim().slice(0, 120)] : [],
      x: norm(p.anchor.x),
      y: norm(p.anchor.y),
    })),
  );
  const junctionDocs = await Location.insertMany(
    net.junctions.map((j) => ({ ...base, name: 'Junction', type: 'Junction', x: norm(j.x), y: norm(j.y) })),
  );
  const idOf = new Map(net.junctions.map((j, i) => [j.id, junctionDocs[i]._id]));
  const edgeBase = { tenantId, venueId: floor.venueId, type: 'walk', accessible: true, bidirectional: true };
  const round = (d) => Math.round(d * 10) / 10;
  await NavigationEdge.insertMany([
    ...net.edges.map((e) => ({ ...edgeBase, fromLocationId: idOf.get(e.a), toLocationId: idOf.get(e.b), distanceM: round(e.d) })),
    ...net.links.map((l) => ({ ...edgeBase, fromLocationId: placeDocs[l.place]._id, toLocationId: idOf.get(l.to), distanceM: round(l.d) })),
  ]);

  let qrCodes = 0;
  for (const doc of placeDocs) {
    await createQrCode(String(tenantId), { locationId: String(doc._id) });
    qrCodes += 1;
  }
  invalidateInstructionCache(String(tenantId), String(floor.venueId));

  const connected = new Set(net.links.map((l) => l.place));
  return {
    places: placeDocs.length,
    junctions: junctionDocs.length,
    paths: net.edges.length + net.links.length,
    qrCodes,
    notConnected: places.filter((_, i) => !connected.has(i)).map((p) => p.name),
  };
}
