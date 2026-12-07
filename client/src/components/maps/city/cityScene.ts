import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { CampusFeature } from '@destinofy/shared';
import { toLocalMetres } from '@/lib/geo';
import { CAMPUS_KINDS } from '@/lib/campus';
import {
  grassTexture, parkingTexture, pathTexture, pitchTexture, roadTexture, roofTexture, windowTexture,
} from './cityTextures';

// Game-style 3D city built from the real campus layout (OpenStreetMap):
// textured buildings with windows and rooftop water tanks, asphalt roads with
// lane lines, grounds / parking / lawns, procedural trees, the temple with a
// shikhara and flag, the hospital with a red cross, sky, sun and shadows.
//
// Scene axes: x = east, z = south (−north), y = up, metres around `anchor`.

export interface CityWorld {
  center: { lat: number; lng: number };
  radiusM: number;
  buildings: Array<{ id: number; name?: string; kind?: string; levels?: number; height?: number; outline: Array<[number, number]> }>;
  roads: Array<{ id: number; type: string; name?: string; lanes?: number; path: Array<[number, number]> }>;
  areas: Array<{ id: number; type: string; name?: string; sport?: string; outline: Array<[number, number]> }>;
  trees: Array<[number, number]>;
  /** Places of worship mapped as a single point. */
  shrines?: Array<{ name?: string; at: [number, number] }>;
  /** Floor-plan world: the plan it was fetched for, and whether it's a festival. */
  plan?: { lat: number; lng: number; widthM: number; heightM: number; headingDeg: number };
  event?: boolean;
}

export interface CityLabel {
  text: string;
  position: THREE.Vector3;
  tone: 'hospital' | 'temple' | 'place' | 'you' | 'dest';
}

export interface BuiltCity {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  labels: CityLabel[];
  /** Where the hospital stands (camera target). */
  focus: THREE.Vector3;
  /** Animated each frame (beacons). */
  tick: (t: number) => void;
  /** Ground point (x,z) for a lat/lng. */
  toScene: (lat: number, lng: number) => THREE.Vector3;
  dispose: () => void;
}

const WALLS = ['#f3e9d7', '#ffffff', '#e9c9a7', '#d9d4cc', '#f2d0a9', '#cfe0e8', '#e8d8f0'];
const GLASS = '#5b8db8';

const ROAD_WIDTH: Record<string, number> = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, unclassified: 7, residential: 7,
  service: 5, living_street: 5, pedestrian: 4, footway: 2.5, path: 2, cycleway: 2, steps: 2, track: 3,
};

export function buildCity(world: CityWorld, opts: {
  anchor: { lat: number; lng: number };
  hospitalAt?: { lat: number; lng: number } | null;
  campus?: CampusFeature[];
  route?: Array<{ lat: number; lng: number }>;
  you?: { lat: number; lng: number } | null;
  dest?: { lat: number; lng: number } | null;
  /** Overlay on the Google map: only the models — no sky, ground, roads,
   *  route or beacons (Google draws the map; the floor-plan layer draws the
   *  route), no shadows. */
  overlay?: boolean;
  /** Floor plan corners (TL, TR, BR, BL): a hospital shell is built on this
   *  outline instead of the OSM building standing there. */
  planRect?: Array<{ lat: number; lng: number }>;
  /** Overlay mode: also label the bigger named buildings (the satellite photo has no labels). */
  names?: boolean;
  /** Outline of the building drawn on the floor plan: the hospital walls follow it exactly. */
  hospitalOutline?: Array<{ lat: number; lng: number }>;
}): BuiltCity {
  const scene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
  const labels: CityLabel[] = [];
  const anchor = opts.anchor;

  const v2 = (lng: number, lat: number) => {
    const m = toLocalMetres(anchor, lat, lng);
    return new THREE.Vector2(m.east, m.north);
  };
  const toScene = (lat: number, lng: number) => {
    const m = toLocalMetres(anchor, lat, lng);
    return new THREE.Vector3(m.east, 0, -m.north);
  };

  // ── sky, light, fog ────────────────────────────────────────────────────────
  const overlay = Boolean(opts.overlay);
  const sky = new Sky();
  sky.scale.setScalar(10000);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), THREE.MathUtils.degToRad(140));
  const u = sky.material.uniforms;
  u.turbidity!.value = 5;
  u.rayleigh!.value = 1.4;
  u.mieCoefficient!.value = 0.004;
  u.mieDirectionalG!.value = 0.8;
  u.sunPosition!.value.copy(sunDir);
  if (!overlay) {
    scene.add(sky);
    scene.fog = new THREE.Fog(0xd6e6f2, 700, 1800);
  }

  scene.add(new THREE.HemisphereLight(0xe0f0ff, 0x7a8f4a, 1.25));
  const sun = new THREE.DirectionalLight(0xfff1d6, 3.0);
  sun.position.copy(sunDir).multiplyScalar(600);
  sun.castShadow = !overlay;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -world.radiusM;
  sc.right = sc.top = world.radiusM;
  sc.near = 10;
  sc.far = 1600;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  scene.add(sun);

  // ── ground ─────────────────────────────────────────────────────────────────
  const groundMat = keep(new THREE.MeshStandardMaterial({ map: keep(grassTexture('#86b04e')), roughness: 1 }));
  const ground = new THREE.Mesh(keep(new THREE.CircleGeometry(world.radiusM * 3, 64)), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  if (!overlay) scene.add(ground);

  // ── areas: lawns, grounds, parking, water ──────────────────────────────────
  const areaMat: Record<string, THREE.Material> = {
    grass: keep(new THREE.MeshStandardMaterial({ map: keep(grassTexture('#74c044')), roughness: 1 })),
    wood: keep(new THREE.MeshStandardMaterial({ map: keep(grassTexture('#3f7a2c')), roughness: 1 })),
    farmland: keep(new THREE.MeshStandardMaterial({ map: keep(grassTexture('#a08a52')), roughness: 1 })),
    pitch: keep(new THREE.MeshStandardMaterial({ map: keep(pitchTexture()), roughness: 0.95 })),
    playground: keep(new THREE.MeshStandardMaterial({ color: '#e0b080', roughness: 1 })),
    parking: keep(new THREE.MeshStandardMaterial({ map: keep(parkingTexture()), roughness: 0.9 })),
    construction: keep(new THREE.MeshStandardMaterial({ color: '#b59a76', roughness: 1 })),
    water: keep(new THREE.MeshStandardMaterial({ color: '#3b82c4', roughness: 0.15, metalness: 0.2 })),
  };
  const areaLift: Record<string, number> = { grass: 0.04, wood: 0.04, farmland: 0.03, pitch: 0.08, playground: 0.08, parking: 0.06, construction: 0.05, water: 0.07 };
  for (const a of world.areas) {
    const shape = new THREE.Shape(a.outline.map(([lng, lat]) => v2(lng, lat)));
    const geo = keep(new THREE.ShapeGeometry(shape));
    const mesh = new THREE.Mesh(geo, areaMat[a.type] ?? areaMat.grass!);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = areaLift[a.type] ?? 0.04;
    mesh.receiveShadow = true;
    scene.add(mesh);
    if (a.type === 'pitch') {
      const pts = shape.getPoints().map((p) => new THREE.Vector3(p.x, 0.12, -p.y));
      pts.push(pts[0]!.clone());
      scene.add(new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints(pts)), keep(new THREE.LineBasicMaterial({ color: '#ffffff' }))));
    }
    if (a.name && (a.type === 'pitch' || a.type === 'grass' || a.type === 'water')) {
      const c = centroid(a.outline.map(([lng, lat]) => v2(lng, lat)));
      labels.push({ text: a.name, position: new THREE.Vector3(c.x, 6, -c.y), tone: 'place' });
    }
  }

  // ── roads ──────────────────────────────────────────────────────────────────
  const roadMain = keep(new THREE.MeshStandardMaterial({ map: keep(roadTexture(true)), roughness: 0.85, side: THREE.DoubleSide }));
  const roadPlain = keep(new THREE.MeshStandardMaterial({ map: keep(roadTexture(false)), roughness: 0.85, side: THREE.DoubleSide }));
  const pathMat = keep(new THREE.MeshStandardMaterial({ map: keep(pathTexture()), roughness: 1, side: THREE.DoubleSide }));
  const roadLines: Array<{ pts: THREE.Vector2[]; width: number }> = [];
  for (const r of world.roads) {
    const width = (r.lanes ? Math.max(r.lanes * 3.4, 5) : ROAD_WIDTH[r.type]) ?? 5;
    const pts = r.path.map(([lng, lat]) => v2(lng, lat));
    const isPath = width <= 3;
    const geo = keep(ribbon(pts, width, isPath ? 4 : 8));
    const mat = isPath ? pathMat : width >= 7 ? roadMain : roadPlain;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = isPath ? 0.1 : width >= 10 ? 0.16 : 0.13;
    mesh.receiveShadow = true;
    if (!overlay) scene.add(mesh); // on the Google map, Google's roads stay
    if (!isPath) roadLines.push({ pts, width });
  }

  // ── buildings ──────────────────────────────────────────────────────────────
  const roofMat = keep(new THREE.MeshStandardMaterial({ map: keep(roofTexture()), roughness: 0.95 }));
  const wallMats = WALLS.map((c, i) => keep(new THREE.MeshStandardMaterial({ map: keep(windowTexture(c, GLASS, i + 3)), roughness: 0.8 })));
  const whiteWall = keep(new THREE.MeshStandardMaterial({ map: keep(windowTexture('#ffffff', '#6fa8d6', 2)), roughness: 0.6 }));
  const tankMat = keep(new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.6 }));
  const tankGeo = keep(new THREE.CylinderGeometry(1, 1, 1.8, 14));
  const footprints: THREE.Vector2[][] = [];

  // The hospital: the building containing / nearest to the placed plan.
  const hospitalPt = opts.hospitalAt ? v2(opts.hospitalAt.lng, opts.hospitalAt.lat) : null;
  let hospitalId: number | null = null;
  if (hospitalPt) {
    let best = Infinity;
    for (const b of world.buildings) {
      const poly = b.outline.map(([lng, lat]) => v2(lng, lat));
      const d = pointInPolygon(hospitalPt, poly) ? -1 : centroid(poly).distanceTo(hospitalPt);
      if (d < best) [best, hospitalId] = [d, b.id];
    }
  }

  // Floor plan → the hospital is the biggest OSM building under it (the plan
  // image has margins, so neighbours under its edges stay). That building
  // becomes a see-through shell on its real outline, so the plan shows inside.
  // No OSM building there → the shell goes on the plan outline itself.
  const planPoly = opts.planRect?.map((p) => v2(p.lng, p.lat)) ?? null;
  let shellPoly: THREE.Vector2[] | null = null;
  let shellId: number | null = null;
  if (planPoly) {
    let bestArea = 0;
    for (const b of world.buildings) {
      const poly = b.outline.map(([lng, lat]) => v2(lng, lat));
      if (poly.length < 3 || b.kind === 'temple') continue;
      const area = Math.abs(THREE.ShapeUtils.area(poly));
      const under = pointInPolygon(centroid(poly), planPoly) || pointInPolygon(centroid(planPoly), poly);
      if (under && area > bestArea) [bestArea, shellPoly, shellId] = [area, poly, b.id];
    }
    shellPoly ??= planPoly;
  }
  // The drawing's own outline beats the rough OSM footprint; OSM buildings
  // standing inside it are the same hospital, so they make way.
  const drawn = opts.hospitalOutline && opts.hospitalOutline.length >= 3
    ? opts.hospitalOutline.map((p) => v2(p.lng, p.lat))
    : null;
  if (drawn) shellPoly = drawn;
  const onPlan = (b: { id: number; outline: Array<[number, number]> }) =>
    b.id === shellId || (drawn !== null && pointInPolygon(centroid(b.outline.map(([lng, lat]) => v2(lng, lat))), drawn));

  let focus = new THREE.Vector3();
  for (const b of world.buildings) {
    const poly = b.outline.map(([lng, lat]) => v2(lng, lat));
    if (poly.length < 3) continue;
    if (onPlan(b)) {
      footprints.push(poly);
      continue;
    }
    footprints.push(poly);
    const area = Math.abs(THREE.ShapeUtils.area(poly));
    const seed = b.id % 997;
    const isHospital = b.id === hospitalId || b.kind === 'hospital';
    const isTemple = b.kind === 'temple';
    const c = centroid(poly);

    if (isTemple) {
      const r = Math.max(4, Math.sqrt(area) * 0.5);
      scene.add(temple(new THREE.Vector3(c.x, 0, -c.y), r, keep));
      labels.push({ text: b.name && b.name !== 'Temple' ? `🛕 ${b.name}` : '🛕 Shree Sai Temple', position: new THREE.Vector3(c.x, r * 3.6 + 4, -c.y), tone: 'temple' });
      continue;
    }

    const floors = b.levels ?? (b.height ? b.height / 3.5 : (area < 150 ? 2 : area < 700 ? 3 : 4) + (seed % 3) - 1);
    const h = Math.max(3.5, b.height ?? floors * 3.5);
    const geo = keep(new THREE.ExtrudeGeometry(new THREE.Shape(poly), { depth: h, bevelEnabled: false }));
    geo.rotateX(-Math.PI / 2); // extrude upwards (shape y=north → −z)
    const wall = isHospital ? whiteWall : wallMats[seed % wallMats.length]!;
    const mesh = new THREE.Mesh(geo, [roofMat, wall]);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);

    // Parapet + water tanks: the Indian rooftop look.
    if (area > 120) {
      const tank = new THREE.Mesh(tankGeo, tankMat);
      tank.position.set(c.x + (seed % 5) - 2, h + 0.9, -c.y + (seed % 3) - 1);
      tank.castShadow = true;
      scene.add(tank);
    }
    if (isHospital) {
      const s = Math.min(18, Math.sqrt(area) * 0.35);
      const red = keep(new THREE.MeshStandardMaterial({ color: '#e11d48', emissive: '#7f1d1d', roughness: 0.5 }));
      for (const [w, d] of [[s, s * 0.3], [s * 0.3, s]] as const) {
        const bar = new THREE.Mesh(keep(new THREE.BoxGeometry(w, 0.4, d)), red);
        bar.position.set(c.x, h + 0.3, -c.y);
        scene.add(bar);
      }
      focus = new THREE.Vector3(c.x, h * 0.4, -c.y);
      labels.push({ text: '🏥 Parul Sevashram Hospital', position: new THREE.Vector3(c.x, h + 10, -c.y), tone: 'hospital' });
    } else if (b.name && (overlay ? opts.names && area > 1200 : area > 400)) {
      labels.push({ text: b.name, position: new THREE.Vector3(c.x, h + 4, -c.y), tone: 'place' });
    }
  }

  if (shellPoly) {
    scene.add(hospitalShell(shellPoly, keep));
    footprints.push(shellPoly);
    const c = centroid(shellPoly);
    focus = new THREE.Vector3(c.x, 5, -c.y);
    labels.push({ text: '🏥 Parul Sevashram Hospital', position: new THREE.Vector3(c.x, 22, -c.y), tone: 'hospital' });
  }

  // Admin-added campus features (hand-placed, not from OpenStreetMap).
  for (const f of opts.campus ?? []) {
    if (f.id.startsWith('osm_')) continue;
    const at = toScene(f.lat, f.lng);
    const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
    if (f.kind === 'temple') scene.add(temple(at, Math.max(f.widthM, f.depthM) / 2, keep));
    else if (!k.flat) {
      const box = new THREE.Mesh(keep(new THREE.BoxGeometry(f.widthM, Math.max(f.heightM, 3), f.depthM)), [wallMats[0]!, wallMats[0]!, roofMat, roofMat, wallMats[0]!, wallMats[0]!]);
      box.position.set(at.x, Math.max(f.heightM, 3) / 2, at.z);
      box.rotation.y = -THREE.MathUtils.degToRad(f.rotationDeg);
      box.castShadow = box.receiveShadow = true;
      scene.add(box);
    }
    labels.push({ text: `${k.emoji} ${f.name || k.label}`, position: new THREE.Vector3(at.x, Math.max(f.heightM, 3) + 6, at.z), tone: f.kind === 'temple' ? 'temple' : 'place' });
  }

  // ── trees: mapped ones + along roads + on lawns (game-style greenery) ──────
  const treeSpots: THREE.Vector2[] = world.trees.map(([lng, lat]) => v2(lng, lat));
  const blocked = (p: THREE.Vector2) => footprints.some((poly) => pointInPolygon(p, poly)) ||
    roadLines.some((r) => distToPolyline(p, r.pts) < r.width / 2 + 1);
  for (const r of roadLines) {
    for (const [a, b] of pairs(r.pts)) {
      const len = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      const n = new THREE.Vector2(-dir.y, dir.x);
      for (let s = 6; s < len; s += 13) {
        for (const side of [1, -1]) {
          const p = a.clone().addScaledVector(dir, s).addScaledVector(n, side * (r.width / 2 + 3.5));
          if (!blocked(p)) treeSpots.push(p);
        }
      }
    }
  }
  for (const a of world.areas.filter((x) => x.type === 'grass' || x.type === 'wood')) {
    const poly = a.outline.map(([lng, lat]) => v2(lng, lat));
    const box = new THREE.Box2().setFromPoints(poly);
    const step = a.type === 'wood' ? 7 : 12;
    for (let x = box.min.x; x < box.max.x; x += step) {
      for (let y = box.min.y; y < box.max.y; y += step) {
        const p = new THREE.Vector2(x + (hash(x, y) - 0.5) * step, y + (hash(y, x) - 0.5) * step);
        if (pointInPolygon(p, poly) && !blocked(p)) treeSpots.push(p);
      }
    }
  }
  scene.add(trees(treeSpots.slice(0, 2500), keep));

  // ── route + beacons (GTA-style mission markers) ────────────────────────────
  const beacons: Array<{ mesh: THREE.Mesh; base: number }> = [];
  if (!overlay && opts.route && opts.route.length > 1) {
    const pts = opts.route.map((p) => toScene(p.lat, p.lng).setY(1.2));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    const tube = new THREE.Mesh(
      keep(new THREE.TubeGeometry(curve, Math.max(16, pts.length * 12), 0.9, 8, false)),
      keep(new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.9, depthTest: false })),
    );
    tube.renderOrder = 10;
    scene.add(tube);
  }
  const beacon = (at: THREE.Vector3, color: string, label: string, tone: CityLabel['tone']) => {
    const col = keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false }));
    const pillar = new THREE.Mesh(keep(new THREE.CylinderGeometry(2.4, 2.4, 60, 24, 1, true)), col);
    pillar.position.set(at.x, 30, at.z);
    pillar.renderOrder = 11;
    scene.add(pillar);
    const ring = new THREE.Mesh(keep(new THREE.RingGeometry(2.6, 4.2, 32)), keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, 0.4, at.z);
    ring.renderOrder = 12;
    scene.add(ring);
    beacons.push({ mesh: ring, base: 1 });
    labels.push({ text: label, position: new THREE.Vector3(at.x, 64, at.z), tone });
  };
  if (!overlay && opts.you) beacon(toScene(opts.you.lat, opts.you.lng), '#14b8a6', '📍 You are here', 'you');
  if (!overlay && opts.dest) beacon(toScene(opts.dest.lat, opts.dest.lng), '#facc15', '🏁 Destination', 'dest');

  const tick = (t: number) => {
    for (const b of beacons) {
      const s = 1 + 0.25 * Math.sin(t * 3);
      b.mesh.scale.set(s, s, s);
    }
  };

  return {
    scene,
    sun,
    labels,
    focus,
    tick,
    toScene,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

// ── pieces ───────────────────────────────────────────────────────────────────

/** Hospital shell on the floor-plan outline: see-through window walls (the
 *  plan shows inside), corner pillars, red bands and a red-cross sign. */
function hospitalShell(poly: THREE.Vector2[], keep: <T extends { dispose: () => void }>(x: T) => T) {
  const g = new THREE.Group();
  const H = 14; // 4 floors
  const glass = keep(new THREE.MeshStandardMaterial({
    map: keep(windowTexture('#ffffff', '#7fb3dc', 2)), transparent: true, opacity: 0.25, // clear glass: the floor plan inside stays readable
    depthWrite: false, side: THREE.DoubleSide, roughness: 0.4,
  }));
  const white = keep(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }));
  const red = keep(new THREE.MeshStandardMaterial({ color: '#e11d48', emissive: '#7f1d1d', roughness: 0.45 }));
  for (const [a, b] of pairs([...poly, poly[0]!])) {
    const len = a.distanceTo(b);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const wall = new THREE.Mesh(keep(new THREE.BoxGeometry(len, H, 0.4)), glass);
    wall.position.set(mid.x, H / 2, -mid.y);
    wall.rotation.y = ang;
    g.add(wall);
    for (const [y, hh, mat] of [[H + 0.4, 0.8, red], [0.3, 0.6, white], [H * 0.5, 0.25, white]] as const) {
      const band = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.6, hh, 0.7)), mat);
      band.position.set(mid.x, y, -mid.y);
      band.rotation.y = ang;
      g.add(band);
    }
    const pillar = new THREE.Mesh(keep(new THREE.BoxGeometry(1.2, H + 0.8, 1.2)), white);
    pillar.position.set(a.x, (H + 0.8) / 2, -a.y);
    g.add(pillar);
  }
  // Red-cross sign standing on the roof line.
  const c = centroid(poly);
  const sign = new THREE.Group();
  sign.position.set(c.x, H + 5, -c.y);
  sign.add(new THREE.Mesh(keep(new THREE.BoxGeometry(7, 7, 0.5)), white));
  for (const [w, h] of [[5, 1.6], [1.6, 5]] as const) {
    const bar = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, 0.7)), red);
    sign.add(bar);
  }
  g.add(sign);
  return g;
}

// North-Indian (Nagara) temple: plinth, sanctum with a curved ribbed
// shikhara, amalaka disc, golden kalash and flag, plus a pillared mandapa
// (porch) with its own small dome. r ≈ half the footprint width.
export function temple(at: THREE.Vector3, r: number, keep: <T extends { dispose: () => void }>(x: T) => T) {
  const g = new THREE.Group();
  g.position.copy(at);
  const white = keep(new THREE.MeshStandardMaterial({ color: '#fbf6ee', roughness: 0.65 }));
  const cream = keep(new THREE.MeshStandardMaterial({ color: '#f6e3c3', roughness: 0.6 }));
  const saffron = keep(new THREE.MeshStandardMaterial({ color: '#f59e0b', roughness: 0.55 }));
  const gold = keep(new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.85, roughness: 0.25, emissive: '#6b4e00' }));
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  const s = r * 0.62; // sanctum half-width

  // Plinth + steps (towards +z, the "front").
  add(new THREE.BoxGeometry(r * 2.4, 1.4, r * 3.2), white, 0, 0.7, r * 0.35);
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(r * 1.1, 0.45, 0.9), white, 0, 0.22 + i * 0.45, r * 2.05 - i * 0.9 + 0.9);

  // Sanctum (garbhagriha).
  const wallH = r * 0.95;
  add(new THREE.BoxGeometry(s * 2, wallH, s * 2), cream, 0, 1.4 + wallH / 2, -r * 0.25);
  add(new THREE.BoxGeometry(s * 2.2, 0.5, s * 2.2), saffron, 0, 1.4 + wallH + 0.25, -r * 0.25);

  // Shikhara: curved, 8-ribbed lathe profile (bulges then tapers).
  const H = r * 2.3;
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const k = i / 14;
    prof.push(new THREE.Vector2(s * (1.05 - 0.78 * Math.pow(k, 1.4)) * (1 + 0.06 * Math.sin(k * Math.PI)), k * H));
  }
  const top = 1.4 + wallH + 0.5;
  add(new THREE.LatheGeometry(prof, 8), cream, 0, top, -r * 0.25).rotation.y = Math.PI / 8;
  // Saffron bands up the spire.
  for (const k of [0.25, 0.5, 0.75]) {
    const rr = s * (1.05 - 0.78 * Math.pow(k, 1.4)) * 1.02;
    add(new THREE.CylinderGeometry(rr, rr, 0.35, 8), saffron, 0, top + k * H, -r * 0.25).rotation.y = Math.PI / 8;
  }
  // Amalaka (ribbed disc), kalash, flag.
  const crown = top + H;
  const amalaka = add(new THREE.TorusGeometry(s * 0.32, s * 0.16, 8, 16), cream, 0, crown + s * 0.1, -r * 0.25);
  amalaka.rotation.x = Math.PI / 2;
  add(new THREE.SphereGeometry(s * 0.2, 16, 12), gold, 0, crown + s * 0.42, -r * 0.25);
  add(new THREE.ConeGeometry(s * 0.08, s * 0.4, 8), gold, 0, crown + s * 0.75, -r * 0.25);
  add(new THREE.CylinderGeometry(0.07, 0.07, r * 1.1, 6), white, 0, crown + r * 0.55 + s * 0.6, -r * 0.25);
  const flagGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(r * 0.8, -r * 0.15, 0), new THREE.Vector3(0, -r * 0.35, 0),
  ]);
  flagGeo.setIndex([0, 1, 2]);
  const flag = new THREE.Mesh(keep(flagGeo), keep(new THREE.MeshBasicMaterial({ color: '#f97316', side: THREE.DoubleSide })));
  flag.position.set(0, crown + r * 1.1 + s * 0.6, -r * 0.25);
  g.add(flag);

  // Mandapa: pillared porch in front with a small dome.
  const pz = r * 1.15;
  const ph = wallH * 0.85;
  for (const x of [-r * 0.55, r * 0.55]) for (const z of [pz - r * 0.45, pz + r * 0.45]) {
    add(new THREE.CylinderGeometry(0.28, 0.32, ph, 10), white, x, 1.4 + ph / 2, z);
  }
  add(new THREE.BoxGeometry(r * 1.45, 0.5, r * 1.2), saffron, 0, 1.4 + ph + 0.25, pz);
  add(new THREE.SphereGeometry(r * 0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), cream, 0, 1.4 + ph + 0.5, pz);
  add(new THREE.SphereGeometry(r * 0.09, 12, 8), gold, 0, 1.4 + ph + 0.5 + r * 0.55, pz);
  return g;
}

export function trees(spots: THREE.Vector2[], keep: <T extends { dispose: () => void }>(x: T) => T) {
  const g = new THREE.Group();
  const trunkGeo = keep(new THREE.CylinderGeometry(0.25, 0.35, 3, 6));
  const crownGeo = keep(new THREE.IcosahedronGeometry(2.6, 1));
  const trunkMat = keep(new THREE.MeshStandardMaterial({ color: '#6b4423', roughness: 1 }));
  const crownMat = keep(new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }));
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const greens = ['#3f7d2a', '#4f9a33', '#2f6b26', '#5aa83a', '#467f2c'].map((c) => new THREE.Color(c));
  spots.forEach((p, i) => {
    const s = 0.75 + hash(p.x, p.y) * 0.7;
    m.compose(new THREE.Vector3(p.x, 1.5 * s, -p.y), q, new THREE.Vector3(s, s, s));
    trunks.setMatrixAt(i, m);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(p.y, p.x) * Math.PI);
    m.compose(new THREE.Vector3(p.x, 4.6 * s, -p.y), q, new THREE.Vector3(s, s * 1.1, s));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, greens[i % greens.length]!);
  });
  trunks.castShadow = crowns.castShadow = true;
  g.add(trunks, crowns);
  return g;
}

/** Flat ribbon along a polyline (mitred joins); u across 0..1, v = metres / vScale. */
function ribbon(pts: THREE.Vector2[], width: number, vScale: number) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const prev = pts[i - 1];
    const next = pts[i + 1];
    const d1 = prev ? p.clone().sub(prev).normalize() : null;
    const d2 = next ? next.clone().sub(p).normalize() : null;
    const dir = d1 && d2 ? d1.clone().add(d2).normalize() : (d1 ?? d2 ?? new THREE.Vector2(1, 0));
    const normal = new THREE.Vector2(-dir.y, dir.x);
    const miter = d1 && d2 ? Math.min(2, 1 / Math.max(0.3, normal.dot(new THREE.Vector2(-d1.y, d1.x)))) : 1;
    const half = (width / 2) * miter;
    if (prev) dist += p.distanceTo(prev);
    for (const side of [1, -1]) {
      const q = p.clone().addScaledVector(normal, side * half);
      pos.push(q.x, 0, -q.y);
      uv.push(side > 0 ? 0 : 1, dist / vScale);
    }
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Make sure faces point up regardless of winding.
  const n = geo.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}

export function centroid(poly: THREE.Vector2[]) {
  const c = new THREE.Vector2();
  poly.forEach((p) => c.add(p));
  return c.divideScalar(poly.length || 1);
}

export function pointInPolygon(p: THREE.Vector2, poly: THREE.Vector2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distToPolyline(p: THREE.Vector2, pts: THREE.Vector2[]) {
  let best = Infinity;
  for (const [a, b] of pairs(pts)) {
    const ab = b.clone().sub(a);
    const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
    best = Math.min(best, a.clone().addScaledVector(ab, t).distanceTo(p));
  }
  return best;
}

function* pairs<T>(xs: T[]): Generator<[T, T]> {
  for (let i = 1; i < xs.length; i++) yield [xs[i - 1]!, xs[i]!];
}

export function hash(a: number, b: number) {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
