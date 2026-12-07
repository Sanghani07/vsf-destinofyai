// Turns OpenStreetMap data for a square area into:
//   1. a drawn map image — buildings in 3D-style with shadows, temples,
//      sports grounds with markings, trees, parks, water, parking, roads;
//   2. named places (tidied names, duplicates merged) placed on the image;
//   3. a walking network along the real roads / footpaths, with every
//      place connected to its nearest path.
// Everything is in the plan's own frame: x, y in metres from the image's
// top-left corner (north up), the same frame the floor plan is placed in.
//
// Data © OpenStreetMap contributors (ODbL) — credited on the image.

import { createCanvas } from '@napi-rs/canvas';
import { HttpError } from '../../utils/httpError.js';

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const USER_AGENT = 'DestinofyAI-floorplan/1.0 (indoor/campus navigation admin tool)';

// ---- Fetch ---------------------------------------------------------------

async function overpass(query) {
  let last = '';
  for (const url of OVERPASS_URLS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (attempt) await new Promise((r) => setTimeout(r, 4000));
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'User-Agent': USER_AGENT },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.timeout(100_000),
        });
        if (!res.ok) {
          last = `HTTP ${res.status}`;
          continue;
        }
        const json = await res.json();
        if (json.remark && /error|timeout|limit/i.test(json.remark)) {
          last = json.remark;
          continue;
        }
        return json.elements ?? [];
      } catch (err) {
        last = err instanceof Error ? err.message : String(err);
      }
    }
  }
  throw HttpError.server(`The OpenStreetMap service is busy (${last}). Please try again in a minute.`);
}

/** Local metric frame for a square `area` metres wide centred on lat/lng. */
export function makeFrame(lat, lng, area) {
  const phi = (lat * Math.PI) / 180;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
  const mLng = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
  return {
    area,
    toXY: (la, lo) => ({ x: (lo - lng) * mLng + area / 2, y: (lat - la) * mLat + area / 2 }),
    bbox: {
      s: lat - area / 2 / mLat,
      n: lat + area / 2 / mLat,
      w: lng - area / 2 / mLng,
      e: lng + area / 2 / mLng,
    },
  };
}

export async function fetchOsmArea(frame) {
  // A little margin so roads and buildings on the edge aren't cut short.
  const pad = 0.08;
  const { s, n, w, e } = frame.bbox;
  const dy = (n - s) * pad;
  const dx = (e - w) * pad;
  const bb = `${(s - dy).toFixed(7)},${(w - dx).toFixed(7)},${(n + dy).toFixed(7)},${(e + dx).toFixed(7)}`;
  return overpass(`[out:json][timeout:90][bbox:${bb}];
(
  way["building"];
  way["highway"];
  way["leisure"];
  way["landuse"];
  way["natural"];
  way["amenity"];
  way["man_made"="water_tower"];
  node["natural"="tree"];
  node["amenity"];
  node["barrier"="gate"];
  node["entrance"];
  node["leisure"]["name"];
  node["shop"]["name"];
);
out body geom;`);
}

// ---- Classify ------------------------------------------------------------

const has = (t, k, re) => t[k] != null && re.test(t[k]);
const isTemple = (t) =>
  t.amenity === 'place_of_worship' || has(t, 'building', /^(temple|shrine|church|mosque|chapel|gurudwara)$/);
const GROUND = /^(pitch|stadium|track|playground|sports_centre|recreation_ground)$/;
const GREEN_LEISURE = /^(park|garden|common|dog_park|nature_reserve)$/;
const GREEN_LANDUSE = /^(grass|meadow|recreation_ground|village_green|cemetery|allotments|greenfield)$/;
const WOOD = /^(forest|orchard|plant_nursery)$/;
const ROAD_SKIP = /^(proposed|construction|raceway|bus_guideway|escape|abandoned|platform|elevator|bus_stop|street_lamp|traffic_signals|crossing|stop|give_way|turning_circle)$/;

const ROAD_WIDTH = {
  motorway: 14, trunk: 12, primary: 11, secondary: 10, tertiary: 8, unclassified: 6, residential: 6,
  living_street: 5, service: 5, pedestrian: 4, track: 3.5, cycleway: 2.5, footway: 2.4, path: 2,
  steps: 2, bridleway: 2,
};

// ---- Names ---------------------------------------------------------------

const SMALL = new Set(['of', 'and', 'the', 'for', 'at', 'in', 'on', '&']);

/** "A - block" → "A Block", "fountain park" → "Fountain Park". Acronyms kept. */
export function tidyName(raw) {
  let s = String(raw ?? '').replace(/[_\s]+/g, ' ').trim();
  // A hyphen with a space on either side separates words: "Sardar Bhawan - A".
  s = s.replace(/\s+-\s*|\s*-\s+/g, ' ').replace(/\s{2,}/g, ' ');
  s = s
    .split(' ')
    .map((word, i) => {
      if (!word) return word;
      if (word !== word.toLowerCase()) return word; // already has capitals (PIT, CV, A1)
      if (i > 0 && SMALL.has(word)) return word;
      const at = word.search(/[a-z]/); // "(bba" → "(Bba"
      return at < 0 ? word : word.slice(0, at) + word.charAt(at).toUpperCase() + word.slice(at + 1);
    })
    .join(' ');
  return s.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').slice(0, 120).trim();
}

function defaultName(t) {
  if (isTemple(t)) return 'Temple';
  const sport = (t.sport ?? '').split(';')[0];
  if (t.leisure === 'pitch' || t.leisure === 'stadium') {
    const map = {
      cricket: 'Cricket Ground', soccer: 'Football Ground', football: 'Football Ground',
      basketball: 'Basketball Court', tennis: 'Tennis Court', volleyball: 'Volleyball Court',
      badminton: 'Badminton Court', kabaddi: 'Kabaddi Ground', athletics: 'Athletics Track',
      hockey: 'Hockey Ground', field_hockey: 'Hockey Ground', multi: 'Sports Ground',
    };
    return map[sport] ?? 'Sports Ground';
  }
  if (t.leisure === 'playground') return 'Playground';
  if (t.leisure === 'track') return 'Running Track';
  if (t.amenity === 'parking') return 'Parking';
  if (t.barrier === 'gate' || t.entrance) return 'Gate';
  if (t.amenity === 'toilets') return 'Restroom';
  if (t.amenity === 'drinking_water') return 'Drinking Water';
  return null;
}

/** Event / campus types: Circle, Checkpoint, Block, Ground, Gate, Office, Classroom, Other. */
function eventPlaceType(t) {
  const name = t.name ?? '';
  if (t.barrier === 'gate' || t.entrance || /\b(gate|entrance|entry)\b/i.test(name)) return 'Gate';
  if (t.junction === 'roundabout' || /\b(circle|roundabout|chowk)\b/i.test(name)) return 'Circle';
  if (t.barrier === 'checkpoint' || t.amenity === 'security' || /\b(check ?point|security|registration desk|help ?desk)\b/i.test(name)) return 'Checkpoint';
  if (/\b(class ?rooms?|lecture|seminar hall|tutorial)\b/i.test(name)) return 'Classroom';
  if (t.office || /\b(office|admin|administrative|registrar|dean)\b/i.test(name)) return 'Office';
  if (has(t, 'leisure', GROUND) || has(t, 'leisure', GREEN_LEISURE) || /\b(ground|court|field|stadium|park)\b/i.test(name)) return 'Ground';
  if (t.building && !isTemple(t)) return 'Block';
  return 'Other';
}

function placeType(t, eventTypes = false) {
  if (eventTypes) return eventPlaceType(t);
  if (t.barrier === 'gate' || t.entrance) return 'Entrance';
  if (/\b(gate|entrance|entry)\b/i.test(t.name ?? '')) return 'Entrance';
  if (t.amenity === 'toilets') return 'Restroom';
  if (t.building && !isTemple(t)) return 'Department';
  if (t.amenity && !isTemple(t) && t.amenity !== 'parking') return 'Service';
  return 'Other';
}

// ---- Geometry helpers ----------------------------------------------------

function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return a / 2;
}

function centroid(pts) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    cx += (pts[j].x + pts[i].x) * f;
    cy += (pts[j].y + pts[i].y) * f;
    a += f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = pts.length || 1;
    return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if (pts[i].y > p.y !== pts[j].y > p.y && p.x < ((pts[j].x - pts[i].x) * (p.y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) {
      inside = !inside;
    }
  }
  return inside;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function projectOnSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const q = { x: a.x + t * dx, y: a.y + t * dy };
  return { q, t, d: dist(p, q) };
}

// Deterministic pseudo-random (same map every time for the same data).
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---- Parse OSM elements into drawable / navigable features --------------

export function parseFeatures(elements, frame) {
  const buildings = [], grounds = [], greens = [], woods = [], water = [], parking = [], farmland = [];
  const roads = [], treeRows = [], trees = [], pois = [];

  for (const el of elements) {
    const t = el.tags ?? {};
    if (el.type === 'node') {
      const p = frame.toXY(el.lat, el.lon);
      if (t.natural === 'tree') trees.push(p);
      else pois.push({ id: `n${el.id}`, tags: t, p });
      continue;
    }
    if (el.type !== 'way' || !el.geometry?.length) continue;
    const pts = el.geometry.map((g) => frame.toXY(g.lat, g.lon));
    const closed = el.nodes?.length > 3 && el.nodes[0] === el.nodes[el.nodes.length - 1];
    const f = { id: `w${el.id}`, tags: t, pts, nodes: el.nodes };

    if (t.highway && !ROAD_SKIP.test(t.highway) && t.area !== 'yes') roads.push(f);
    else if (t.natural === 'tree_row') treeRows.push(f);
    else if (!closed) continue;
    else if (t.building || isTemple(t)) buildings.push(f);
    else if (has(t, 'leisure', GROUND)) grounds.push(f);
    else if (t.amenity === 'parking') parking.push(f);
    else if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.leisure === 'swimming_pool') water.push(f);
    else if (has(t, 'landuse', WOOD) || t.natural === 'wood' || t.natural === 'scrub') woods.push(f);
    else if (has(t, 'leisure', GREEN_LEISURE) || has(t, 'landuse', GREEN_LANDUSE) || t.natural === 'grassland') greens.push(f);
    else if (t.landuse === 'farmland' || t.landuse === 'farmyard') farmland.push(f);
  }
  return { buildings, grounds, greens, woods, water, parking, farmland, roads, treeRows, trees, pois };
}

// ---- Places --------------------------------------------------------------

/**
 * Named places, each anchored where a visitor would arrive: the point of
 * the outline nearest to a road (a building's "door"), or the point itself.
 */
export function buildPlaces(F, area, { eventTypes = false } = {}) {
  const roadSegs = [];
  for (const r of F.roads) for (let i = 1; i < r.pts.length; i += 1) roadSegs.push([r.pts[i - 1], r.pts[i]]);
  const nearestRoadPoint = (p) => {
    let best = null;
    for (const [a, b] of roadSegs) {
      const pr = projectOnSegment(p, a, b);
      if (!best || pr.d < best.d) best = pr;
    }
    return best;
  };
  const door = (pts) => {
    let best = null;
    for (let i = 1; i < pts.length; i += 1) {
      const mid = { x: (pts[i - 1].x + pts[i].x) / 2, y: (pts[i - 1].y + pts[i].y) / 2 };
      const r = nearestRoadPoint(mid);
      if (r && (!best || r.d < best.d)) best = { d: r.d, p: mid };
    }
    return best?.p ?? centroid(pts);
  };

  const raw = [];
  const add = (tags, anchor, sizeM, label) => {
    const original = tags.name ?? tags['name:en'] ?? null;
    const name = original ? tidyName(original) : defaultName(tags);
    if (!name) return;
    raw.push({ name, original, type: placeType(tags, eventTypes), anchor, label, sizeM, tags });
  };

  // Traffic circles / roundabouts (event maps only): a place in the middle,
  // linked to the ring road around it.
  if (eventTypes) {
    for (const r of F.roads) {
      const closed = r.nodes?.length > 3 && r.nodes[0] === r.nodes[r.nodes.length - 1];
      if (!closed) continue;
      // Tagged as a roundabout, or shaped like one: a small, round road loop
      // (mappers often leave the roundabout tag off).
      const tagged = r.tags.junction === 'roundabout' || r.tags.junction === 'circular';
      const a = Math.abs(polygonArea(r.pts));
      let perim = 0;
      for (let i = 1; i < r.pts.length; i += 1) perim += dist(r.pts[i - 1], r.pts[i]);
      const roundness = perim > 0 ? (4 * Math.PI * a) / (perim * perim) : 0; // 1 = perfect circle
      const across = Math.sqrt((4 * a) / Math.PI);
      if (!tagged && !(roundness > 0.75 && across <= 120)) continue;
      const c = centroid(r.pts);
      add({ ...r.tags, name: r.tags.name ?? 'Circle', junction: 'roundabout', highway: undefined }, c, 30, c);
    }
  }

  for (const f of [...F.buildings, ...F.grounds, ...F.parking]) {
    const named = f.tags.name || isTemple(f.tags) || f.tags.leisure || f.tags.amenity === 'parking';
    if (!named) continue;
    const a = Math.abs(polygonArea(f.pts));
    if (!f.tags.name && a < 150) continue; // tiny unnamed shapes: skip
    add(f.tags, door(f.pts), Math.sqrt(a), centroid(f.pts));
  }
  for (const f of F.greens) if (f.tags.name) add(f.tags, door(f.pts), Math.sqrt(Math.abs(polygonArea(f.pts))), centroid(f.pts));
  for (const poi of F.pois) {
    const t = poi.tags;
    const useful = t.barrier === 'gate' || t.entrance || isTemple(t) || t.name || t.amenity === 'toilets';
    if (!useful || /^(bench|waste_basket|vending_machine|parking_space|bicycle_parking|recycling)$/.test(t.amenity ?? '')) continue;
    add(t, poi.p, 0, poi.p);
  }

  // Same word, same spelling everywhere: "Bba" becomes "BBA" when another
  // name on this map writes it "BBA".
  const casing = new Map();
  for (const r of raw) {
    for (const w of (r.original ?? '').split(/[^A-Za-z0-9]+/)) {
      if (w.length >= 2 && w === w.toUpperCase() && /[A-Z]/.test(w)) casing.set(w.toLowerCase(), w);
    }
  }
  for (const r of raw) {
    r.name = r.name.replace(/[A-Za-z0-9]+/g, (w) => (w !== w.toUpperCase() && casing.has(w.toLowerCase()) ? casing.get(w.toLowerCase()) : w));
  }

  // Inside the plan only.
  const inside = raw.filter((r) => r.anchor.x >= 0 && r.anchor.y >= 0 && r.anchor.x <= area && r.anchor.y <= area);

  // Merge duplicates: same name close together = one place (keep the
  // biggest); same name far apart = numbered ("Parking 2").
  inside.sort((a, b) => b.sizeM - a.sizeM);
  const key = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
  const kept = [];
  for (const r of inside) {
    const same = kept.filter((k) => key(k.baseName) === key(r.name));
    if (same.some((k) => dist(k.anchor, r.anchor) < 80)) continue;
    kept.push({ ...r, baseName: r.name, name: same.length ? `${r.name} ${same.length + 1}` : r.name });
  }
  return kept;
}

// ---- Walking network -----------------------------------------------------

/**
 * Junctions + edges along the roads/footpaths, then every place connected
 * to its nearest path. Parts of the network no place connects to are dropped.
 */
export function buildNetwork(F, places, area) {
  const usage = new Map();
  for (const r of F.roads) for (const n of new Set(r.nodes)) usage.set(n, (usage.get(n) ?? 0) + 1);

  const nodes = new Map(); // osm node id → { id, x, y }
  const edges = [];
  const insideArea = (p) => p.x >= -1 && p.y >= -1 && p.x <= area + 1 && p.y <= area + 1;
  const nodeFor = (osmId, p) => {
    if (!nodes.has(osmId)) nodes.set(osmId, { id: `j${osmId}`, x: p.x, y: p.y });
    return nodes.get(osmId);
  };

  for (const r of F.roads) {
    let prev = null; // last kept vertex
    let acc = 0;
    let prevPt = null;
    let prevDir = null;
    for (let i = 0; i < r.pts.length; i += 1) {
      const p = r.pts[i];
      const inArea = insideArea(p);
      if (!inArea) {
        prev = null; prevPt = null; prevDir = null; acc = 0;
        continue;
      }
      if (prevPt) acc += dist(prevPt, p);
      const next = r.pts[i + 1];
      const isEnd = i === 0 || i === r.pts.length - 1 || !prev || (next && !insideArea(next));
      const isJoin = (usage.get(r.nodes[i]) ?? 0) > 1;
      let turn = 0;
      if (prevPt && next) {
        const d1 = Math.atan2(p.y - prevPt.y, p.x - prevPt.x);
        const d2 = Math.atan2(next.y - p.y, next.x - p.x);
        turn = Math.abs(((d2 - d1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      }
      if (isEnd || isJoin || turn > 0.35 || acc > 45) {
        const n = nodeFor(r.nodes[i], p);
        if (prev && prev !== n && acc > 0.5) edges.push({ a: prev.id, b: n.id, d: acc });
        prev = n;
        acc = 0;
      }
      prevPt = p;
      prevDir = turn;
    }
  }

  const byId = new Map([...nodes.values()].map((n) => [n.id, n]));
  let seq = 0;

  // Connect each place to the nearest point on the network.
  const links = [];
  for (const [pi, place] of places.entries()) {
    let best = null;
    for (const [ei, e] of edges.entries()) {
      const A = byId.get(e.a), B = byId.get(e.b);
      const pr = projectOnSegment(place.anchor, A, B);
      if (!best || pr.d < best.d) best = { ...pr, ei };
    }
    if (!best || best.d > 150) continue; // too far from any path: left unconnected
    const e = edges[best.ei];
    const A = byId.get(e.a), B = byId.get(e.b);
    let target;
    if (dist(best.q, A) < 6) target = A;
    else if (dist(best.q, B) < 6) target = B;
    else {
      target = { id: `s${(seq += 1)}`, x: best.q.x, y: best.q.y };
      byId.set(target.id, target);
      const da = e.d * best.t;
      edges.splice(best.ei, 1, { a: e.a, b: target.id, d: Math.max(0.5, da) }, { a: target.id, b: e.b, d: Math.max(0.5, e.d - da) });
    }
    links.push({ place: pi, to: target.id, d: Math.max(0.5, best.d) });
  }

  // Keep only the parts of the network that some place is connected to.
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.a)) adj.set(e.a, []);
    if (!adj.has(e.b)) adj.set(e.b, []);
    adj.get(e.a).push(e.b);
    adj.get(e.b).push(e.a);
  }
  const keep = new Set();
  const stack = links.map((l) => l.to);
  while (stack.length) {
    const id = stack.pop();
    if (keep.has(id)) continue;
    keep.add(id);
    for (const n of adj.get(id) ?? []) if (!keep.has(n)) stack.push(n);
  }
  const junctions = [...keep].map((id) => byId.get(id)).filter((n) => n.x >= 0 && n.y >= 0 && n.x <= area && n.y <= area);
  const junctionIds = new Set(junctions.map((j) => j.id));
  return {
    junctions,
    edges: edges.filter((e) => junctionIds.has(e.a) && junctionIds.has(e.b)),
    links: links.filter((l) => junctionIds.has(l.to)),
  };
}

// ---- Drawing -------------------------------------------------------------

const COLORS = {
  ground: '#f1ede4',
  farmland: '#e9ecd0',
  green: '#cfe8b8',
  wood: '#b9dca0',
  water: '#a7d4f2',
  waterEdge: '#7fb8e0',
  parking: '#dfe2ea',
  pitch: '#7fc77c',
  pitchStripe: '#74bd71',
  roadCasing: '#cfc8ba',
  road: '#ffffff',
  majorRoad: '#fbe7a6',
  path: '#fbf8f1',
  tree: '#4f9d4a',
  treeDark: '#3c7f38',
  shadow: 'rgba(40, 40, 60, 0.18)',
  templeWall: '#d9762b',
  templeRoof: '#f4a742',
  label: '#1f2937',
};
const BUILDING_PALETTE = [
  ['#c9ced8', '#eef0f4'], ['#d4c7b5', '#f3ebdf'], ['#c3cfd9', '#e7eef5'],
  ['#d6c2c2', '#f4e7e7'], ['#c8d3c4', '#ebf2e8'], ['#d2cbb9', '#f2eedf'],
];

export function renderDrawnMap(F, places, area, maxSidePx = 3072) {
  const mpp = Math.max(0.35, area / maxSidePx); // metres per pixel
  const side = Math.round(area / mpp);
  const k = 1 / mpp;
  const canvas = createCanvas(side, side);
  const ctx = canvas.getContext('2d');
  const P = (p) => [p.x * k, p.y * k];
  const poly = (pts, dx = 0, dy = 0) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x * k + dx, p.y * k + dy) : ctx.moveTo(p.x * k + dx, p.y * k + dy)));
    ctx.closePath();
  };
  const line = (pts) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(...P(p)) : ctx.moveTo(...P(p))));
  };

  ctx.fillStyle = COLORS.ground;
  ctx.fillRect(0, 0, side, side);

  const fillAll = (list, color, stroke) => {
    for (const f of list) {
      poly(f.pts);
      ctx.fillStyle = color;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = Math.max(1, 0.6 * k);
        ctx.stroke();
      }
    }
  };
  fillAll(F.farmland, COLORS.farmland);
  fillAll(F.greens, COLORS.green);
  fillAll(F.woods, COLORS.wood);
  fillAll(F.water, COLORS.water, COLORS.waterEdge);

  // Parking: grey with bay lines.
  for (const f of F.parking) {
    poly(f.pts);
    ctx.fillStyle = COLORS.parking;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1, 0.25 * k);
    const xs = f.pts.map((p) => p.x), ys = f.pts.map((p) => p.y);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += 2.6) {
      ctx.beginPath();
      ctx.moveTo(x * k, Math.min(...ys) * k);
      ctx.lineTo(x * k, Math.max(...ys) * k);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Sports grounds: mowing stripes, white boundary, a few markings.
  for (const f of F.grounds) {
    const xs = f.pts.map((p) => p.x), ys = f.pts.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    poly(f.pts);
    ctx.fillStyle = COLORS.pitch;
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = COLORS.pitchStripe;
    const wide = x1 - x0 > y1 - y0;
    for (let s = 0, i = 0; s < (wide ? x1 - x0 : y1 - y0); s += 6, i += 1) {
      if (i % 2) continue;
      if (wide) ctx.fillRect((x0 + s) * k, y0 * k, 6 * k, (y1 - y0) * k);
      else ctx.fillRect(x0 * k, (y0 + s) * k, (x1 - x0) * k, 6 * k);
    }
    ctx.restore();
    // Boundary line, 1.5 m inside the edge.
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = Math.max(1.2, 0.3 * k);
    poly(f.pts);
    ctx.stroke();
    ctx.save();
    poly(f.pts);
    ctx.clip(); // markings stay inside the ground
    const c = centroid(f.pts);
    const sport = f.tags.sport ?? '';
    const r = Math.min(x1 - x0, y1 - y0);
    if (/cricket/.test(sport)) {
      ctx.fillStyle = '#d8c39a';
      const [pw, ph] = wide ? [20, 3] : [3, 20];
      ctx.fillRect((c.x - pw / 2) * k, (c.y - ph / 2) * k, pw * k, ph * k);
      ctx.beginPath();
      ctx.arc(c.x * k, c.y * k, r * 0.18 * k, 0, Math.PI * 2);
      ctx.stroke();
    } else if (r > 12) {
      ctx.beginPath();
      if (wide) {
        ctx.moveTo(c.x * k, y0 * k);
        ctx.lineTo(c.x * k, y1 * k);
      } else {
        ctx.moveTo(x0 * k, c.y * k);
        ctx.lineTo(x1 * k, c.y * k);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x * k, c.y * k, Math.min(9, r * 0.15) * k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Roads: casing first, then fill; footpaths thin, main roads yellow.
  const roadW = (t) => ROAD_WIDTH[t.highway] ?? 4;
  const sortedRoads = [...F.roads].sort((a, b) => roadW(a.tags) - roadW(b.tags));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const r of sortedRoads) {
    line(r.pts);
    ctx.strokeStyle = COLORS.roadCasing;
    ctx.lineWidth = Math.max(2, (roadW(r.tags) + 1.2) * k);
    ctx.stroke();
  }
  for (const r of sortedRoads) {
    line(r.pts);
    const w = roadW(r.tags);
    ctx.strokeStyle = w >= 10 ? COLORS.majorRoad : w <= 2.5 ? COLORS.path : COLORS.road;
    ctx.lineWidth = Math.max(1.2, w * k);
    ctx.stroke();
    if (w >= 10) {
      // centre line
      ctx.setLineDash([3 * k, 3 * k]);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, 0.2 * k);
      line(r.pts);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Trees: real tree points, tree rows, and planted inside woods / parks.
  const treePts = [...F.trees];
  for (const row of F.treeRows) {
    for (let i = 1; i < row.pts.length; i += 1) {
      const a = row.pts[i - 1], b = row.pts[i];
      const n = Math.max(1, Math.round(dist(a, b) / 7));
      for (let j = 0; j < n; j += 1) treePts.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n });
    }
  }
  for (const [list, spacing] of [[F.woods, 7], [F.greens, 14]]) {
    for (const f of list) {
      const xs = f.pts.map((p) => p.x), ys = f.pts.map((p) => p.y);
      const rand = rng(Math.round(xs[0] * 13 + ys[0] * 7));
      let count = 0;
      for (let x = Math.min(...xs); x < Math.max(...xs) && count < 400; x += spacing) {
        for (let y = Math.min(...ys); y < Math.max(...ys) && count < 400; y += spacing) {
          const p = { x: x + (rand() - 0.5) * spacing * 0.8, y: y + (rand() - 0.5) * spacing * 0.8 };
          if (pointInPolygon(p, f.pts) && rand() > 0.35) {
            treePts.push(p);
            count += 1;
          }
        }
      }
    }
  }
  // Roadside trees, both sides, where there is open ground (OSM rarely maps
  // individual trees, and a campus without any looks wrong).
  const blockers = [...F.buildings, ...F.grounds, ...F.parking, ...F.water].map((f) => {
    const xs = f.pts.map((p) => p.x), ys = f.pts.map((p) => p.y);
    return { pts: f.pts, bb: [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2] };
  });
  const roadSegs = [];
  for (const r of F.roads) for (let i = 1; i < r.pts.length; i += 1) roadSegs.push([r.pts[i - 1], r.pts[i], roadW(r.tags)]);
  const openGround = (p) =>
    p.x > 0 && p.y > 0 && p.x < area && p.y < area &&
    !blockers.some((b) => p.x >= b.bb[0] && p.x <= b.bb[2] && p.y >= b.bb[1] && p.y <= b.bb[3] && pointInPolygon(p, b.pts)) &&
    !roadSegs.some(([a, b, w]) => projectOnSegment(p, a, b).d < w / 2 + 1.8) &&
    !treePts.some((t) => dist(t, p) < 5);
  for (const r of F.roads) {
    const w = roadW(r.tags);
    if (w < 4) continue; // not along footpaths
    for (let i = 1; i < r.pts.length; i += 1) {
      const a = r.pts[i - 1], b = r.pts[i];
      const len = dist(a, b);
      if (len < 1) continue;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const off = w / 2 + 3.2;
      for (let s2 = 6; s2 < len - 3; s2 += 13) {
        for (const side of [1, -1]) {
          const p = { x: a.x + ((b.x - a.x) * s2) / len + nx * off * side, y: a.y + ((b.y - a.y) * s2) / len + ny * off * side };
          if (openGround(p)) treePts.push(p);
        }
      }
    }
  }

  const drawTree = (p, rM) => {
    const r = Math.max(2, rM * k);
    ctx.fillStyle = COLORS.shadow;
    ctx.beginPath();
    ctx.arc(p.x * k + r * 0.35, p.y * k + r * 0.35, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.treeDark;
    ctx.beginPath();
    ctx.arc(p.x * k, p.y * k, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.tree;
    ctx.beginPath();
    ctx.arc(p.x * k - r * 0.2, p.y * k - r * 0.2, r * 0.75, 0, Math.PI * 2);
    ctx.fill();
  };
  const treeRand = rng(42);
  for (const p of treePts) drawTree(p, 2.6 + treeRand() * 1.4);

  // Buildings: shadow, walls, roof (extruded "up" the image), north first so
  // nearer buildings overlap the ones behind them.
  const heightOf = (t) => {
    const h = Number.parseFloat(t.height);
    if (Number.isFinite(h)) return h;
    const lv = Number.parseFloat(t['building:levels']);
    return Number.isFinite(lv) ? lv * 3.4 : t.name ? 7 : 4;
  };
  const items = F.buildings.map((f) => ({ f, h: heightOf(f.tags), maxY: Math.max(...f.pts.map((p) => p.y)) }));
  for (const { f, h } of items) {
    poly(f.pts, h * 0.45 * k, h * 0.25 * k);
    ctx.fillStyle = COLORS.shadow;
    ctx.fill();
  }
  items.sort((a, b) => a.maxY - b.maxY);
  for (const { f, h } of items) {
    const temple = isTemple(f.tags);
    let hash = 0;
    for (const ch of f.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const [wall, roof] = temple ? [COLORS.templeWall, COLORS.templeRoof] : BUILDING_PALETTE[hash % BUILDING_PALETTE.length];
    const ox = h * 0.18 * k, oy = -h * 0.42 * k; // roof offset (pseudo-3D)
    ctx.fillStyle = wall;
    ctx.strokeStyle = 'rgba(0,0,0,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i < f.pts.length - 1; i += 1) {
      const [a, b] = [f.pts[i], f.pts[i + 1]];
      ctx.beginPath();
      ctx.moveTo(a.x * k, a.y * k);
      ctx.lineTo(b.x * k, b.y * k);
      ctx.lineTo(b.x * k + ox, b.y * k + oy);
      ctx.lineTo(a.x * k + ox, a.y * k + oy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    poly(f.pts, ox, oy);
    ctx.fillStyle = roof;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1, 0.25 * k);
    ctx.stroke();
    if (temple) drawTempleSpire(ctx, centroid(f.pts), ox, oy, k, Math.sqrt(Math.abs(polygonArea(f.pts))));
  }
  // Temples mapped only as a point.
  for (const poi of F.pois) {
    if (!isTemple(poi.tags)) continue;
    const inBuilding = F.buildings.some((b) => isTemple(b.tags) && pointInPolygon(poi.p, b.pts));
    if (!inBuilding) drawTempleSpire(ctx, poi.p, 0, 0, k, 10);
  }

  // Parking signs.
  for (const f of F.parking) {
    const c = centroid(f.pts);
    const s = Math.max(14, 5 * k);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(c.x * k - s / 2, c.y * k - s / 2, s, s);
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.round(s * 0.75)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('P', c.x * k, c.y * k + 1);
  }

  // Labels — biggest places first, skipped where they would overlap.
  const fontPx = Math.max(13, Math.round(side / 125));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const boxes = [];
  for (const pl of [...places].sort((a, b) => b.sizeM - a.sizeM)) {
    const at = pl.label ?? pl.anchor;
    const isBuilding = !!pl.tags.building;
    const h = isBuilding ? heightOf(pl.tags) : 0;
    const x = at.x * k + h * 0.18 * k;
    const y = at.y * k - h * 0.42 * k;
    const size = pl.sizeM > 60 ? fontPx * 1.1 : fontPx;
    ctx.font = `600 ${Math.round(size)}px sans-serif`;
    const w = ctx.measureText(pl.name).width;
    const box = [x - w / 2 - 3, y - size / 2 - 2, x + w / 2 + 3, y + size / 2 + 2];
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    boxes.push(box);
    ctx.lineWidth = Math.max(3, size / 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.strokeText(pl.name, x, y);
    ctx.fillStyle = COLORS.label;
    ctx.fillText(pl.name, x, y);
  }

  // North arrow + credit.
  const na = Math.max(26, side / 40);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(na * 1.2, na * 1.2, na * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.moveTo(na * 1.2, na * 0.5);
  ctx.lineTo(na * 1.55, na * 1.55);
  ctx.lineTo(na * 1.2, na * 1.3);
  ctx.lineTo(na * 0.85, na * 1.55);
  ctx.closePath();
  ctx.fill();
  ctx.font = `bold ${Math.round(na * 0.45)}px sans-serif`;
  ctx.fillText('N', na * 1.2, na * 1.85);

  const credit = 'Map data © OpenStreetMap contributors';
  ctx.font = `${Math.max(12, Math.round(side / 160))}px sans-serif`;
  const cw = ctx.measureText(credit).width + 12;
  const ch = Math.max(18, side / 110);
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillRect(side - cw, side - ch, cw, ch);
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'right';
  ctx.fillText(credit, side - 6, side - ch / 2);

  return { canvas, side, metres: side * mpp };
}

function drawTempleSpire(ctx, c, ox, oy, k, sizeM) {
  const base = Math.max(10, Math.min(18, sizeM * 0.45)) * k;
  const x = c.x * k + ox, y = c.y * k + oy;
  // Shikhara: stepped tower, saffron flag on top.
  ctx.fillStyle = '#c2571a';
  ctx.beginPath();
  ctx.moveTo(x - base * 0.45, y + base * 0.35);
  ctx.quadraticCurveTo(x - base * 0.35, y - base * 0.5, x, y - base * 0.95);
  ctx.quadraticCurveTo(x + base * 0.35, y - base * 0.5, x + base * 0.45, y + base * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,230,180,0.8)';
  ctx.lineWidth = Math.max(1, base * 0.04);
  for (let i = 1; i <= 3; i += 1) {
    const yy = y + base * 0.35 - (i * base * 0.3);
    const half = base * 0.45 * (1 - i * 0.22);
    ctx.beginPath();
    ctx.moveTo(x - half, yy);
    ctx.lineTo(x + half, yy);
    ctx.stroke();
  }
  ctx.strokeStyle = '#7c2d12';
  ctx.lineWidth = Math.max(1, base * 0.05);
  ctx.beginPath();
  ctx.moveTo(x, y - base * 0.95);
  ctx.lineTo(x, y - base * 1.35);
  ctx.stroke();
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(x, y - base * 1.35);
  ctx.lineTo(x + base * 0.35, y - base * 1.25);
  ctx.lineTo(x, y - base * 1.15);
  ctx.closePath();
  ctx.fill();
}
