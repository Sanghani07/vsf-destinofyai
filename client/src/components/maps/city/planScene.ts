import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { toLocalMetres, type PlanGeo } from '@/lib/geo';
import type { PlanPoint } from '../PlanOnMap';
import { centroid, distToPolyline, hash, pointInPolygon, temple, trees, type CityLabel, type CityWorld } from './cityScene';
import { roofTexture, windowTexture } from './cityTextures';

// 3D model of one floor plan and nothing around it: the plan image is the
// ground of a diorama tile, and on it stand the real buildings (OpenStreetMap
// footprints, textured walls with windows), the temple, trees along the
// roads, and — for a festival — the stall tents on the football ground.
// The route and the "You are here" / destination beacons sit on top.
//
// Scene axes follow the plan, not the compass: x = plan right, z = plan down,
// y = up, metres from the plan centre. So the plan is drawn upright.

const WALLS = ['#f3e9d7', '#ffffff', '#e9c9a7', '#d9d4cc', '#f2d0a9', '#cfe0e8', '#e8d8f0'];
const GLASS = '#5b8db8';
/** VSF stall canopy colours. */
const TENT_COLORS = ['#f97316', '#2563eb', '#16a34a', '#9333ea', '#e11d48'];
const TENT_COUNT = 20;

const ROAD_WIDTH: Record<string, number> = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, unclassified: 7, residential: 7,
  service: 5, living_street: 5, pedestrian: 4, footway: 2.5, path: 2, cycleway: 2, track: 3,
};

type Keep = <T extends { dispose: () => void }>(x: T) => T;

export interface PlanScene {
  scene: THREE.Scene;
  /** Building-name labels (faded in by distance). */
  placeLabels: CSS2DObject[];
  /** Replaces the route, the "You are here" and destination markers. */
  setRoute: (r: { route?: PlanPoint[]; origin?: PlanPoint | null; destination?: PlanPoint | null }) => void;
  /** Moves the live (walking) position dot; null hides it. */
  setLive: (p: PlanPoint | null) => void;
  /** Where the live dot is drawn right now (it glides to its goal). */
  liveAt: () => THREE.Vector3 | null;
  /** Plan fraction → scene point on the ground. */
  fromPlan: (p: PlanPoint, y?: number) => THREE.Vector3;
  /** Centre of the festival tents, when there are any. */
  tentsAt: THREE.Vector3 | null;
  tick: (t: number) => void;
  dispose: () => void;
}

export function buildPlanScene(opts: { plan: PlanGeo; planImage: THREE.Texture; world: CityWorld | null }): PlanScene {
  const { plan, world } = opts;
  const W = plan.widthM, H = plan.heightM;
  const scene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  const keep: Keep = (x) => (disposables.push(x), x);
  const placeLabels: CSS2DObject[] = [];
  const addLabel = (parent: THREE.Object3D, text: string, at: THREE.Vector3, tone: CityLabel['tone']) => {
    const obj = makeLabel(text, tone);
    obj.position.copy(at);
    parent.add(obj);
    if (tone === 'place') placeLabels.push(obj);
    return obj;
  };

  // lng/lat → plan frame (right, up) in metres.
  const hd = (plan.headingDeg * Math.PI) / 180;
  const v2 = (lng: number, lat: number) => {
    const m = toLocalMetres(plan, lat, lng);
    return new THREE.Vector2(m.east * Math.cos(hd) - m.north * Math.sin(hd), m.east * Math.sin(hd) + m.north * Math.cos(hd));
  };
  const onPlan = (p: THREE.Vector2, margin = 0) => Math.abs(p.x) <= W / 2 - margin && Math.abs(p.y) <= H / 2 - margin;
  const fromPlan = (pt: PlanPoint, y = 0) => new THREE.Vector3((pt.x - 0.5) * W, y, (pt.y - 0.5) * H);

  // ── light ──────────────────────────────────────────────────────────────────
  scene.add(new THREE.HemisphereLight(0xeaf4ff, 0x8a8f6a, 1.35));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
  sun.position.set(-W * 0.35, Math.max(W, H) * 0.6, -H * 0.25);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -Math.max(W, H) * 0.62;
  sc.right = sc.top = Math.max(W, H) * 0.62;
  sc.near = 10;
  sc.far = Math.max(W, H) * 2.5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.5;
  scene.add(sun);

  // ── the plan as a diorama tile ─────────────────────────────────────────────
  const top = new THREE.Mesh(keep(new THREE.PlaneGeometry(W, H)), keep(new THREE.MeshStandardMaterial({ map: opts.planImage, roughness: 1 })));
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  scene.add(top);
  // The base starts well below the map surface: closer, it flickers through
  // the map from far away (depth precision).
  const depth = Math.max(6, Math.min(W, H) * 0.02);
  const slab = new THREE.Mesh(keep(new THREE.BoxGeometry(W, depth, H)), keep(new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 1 })));
  slab.position.y = -depth / 2 - 2;
  scene.add(slab);
  const rim = new THREE.Mesh(keep(new THREE.BoxGeometry(W + 1.2, 1, H + 1.2)), keep(new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 1 })));
  rim.position.y = -depth - 2.5;
  scene.add(rim);

  // ── buildings, temple ──────────────────────────────────────────────────────
  const roofMat = keep(new THREE.MeshStandardMaterial({ map: keep(roofTexture()), roughness: 0.95 }));
  const wallMats = WALLS.map((c, i) => keep(new THREE.MeshStandardMaterial({ map: keep(windowTexture(c, GLASS, i + 3)), roughness: 0.8 })));
  const parapetMat = keep(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.7 }));
  const tankMat = keep(new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.6 }));
  const tankGeo = keep(new THREE.CylinderGeometry(1, 1, 1.8, 14));
  const footprints: THREE.Vector2[][] = [];
  const templeSpots: Array<{ at: THREE.Vector2; r: number; name?: string }> = [];

  for (const b of world?.buildings ?? []) {
    const poly = b.outline.map(([lng, lat]) => v2(lng, lat));
    if (poly.length < 3) continue;
    const c = centroid(poly);
    if (!onPlan(c, 2)) continue;
    footprints.push(poly);
    const area = Math.abs(THREE.ShapeUtils.area(poly));
    if (b.kind === 'temple') {
      templeSpots.push({ at: c, r: Math.max(5, Math.min(14, Math.sqrt(area) * 0.5)), name: b.name });
      continue;
    }
    const seed = b.id % 997;
    const floors = b.levels ?? (b.height ? b.height / 3.5 : (area < 150 ? 2 : area < 700 ? 3 : area < 2500 ? 4 : 5) + (seed % 2));
    const h = Math.max(3.5, b.height ?? floors * 3.5);
    const geo = keep(new THREE.ExtrudeGeometry(new THREE.Shape(poly), { depth: h, bevelEnabled: false }));
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, [roofMat, wallMats[seed % wallMats.length]!]);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    // Parapet around the roof + water tank: the Indian campus rooftop look.
    const ring = [...poly, poly[0]!];
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1]!, bb = ring[i]!;
      const len = a.distanceTo(bb);
      if (len < 0.5) continue;
      const wall = new THREE.Mesh(keep(new THREE.BoxGeometry(len, 0.9, 0.35)), parapetMat);
      wall.position.set((a.x + bb.x) / 2, h + 0.45, -(a.y + bb.y) / 2);
      wall.rotation.y = Math.atan2(bb.y - a.y, bb.x - a.x);
      wall.castShadow = true;
      scene.add(wall);
    }
    if (area > 150) {
      const tank = new THREE.Mesh(tankGeo, tankMat);
      tank.position.set(c.x + (seed % 5) - 2, h + 0.9, -c.y + (seed % 3) - 1);
      tank.castShadow = true;
      scene.add(tank);
    }
    if (b.name && area > 250) addLabel(scene, b.name, new THREE.Vector3(c.x, h + 5, -c.y), 'place');
  }
  for (const s of world?.shrines ?? []) {
    const at = v2(s.at[0], s.at[1]);
    if (onPlan(at, 5) && !templeSpots.some((t) => t.at.distanceTo(at) < 25)) templeSpots.push({ at, r: 6, name: s.name });
  }
  for (const t of templeSpots) {
    scene.add(temple(new THREE.Vector3(t.at.x, 0, -t.at.y), t.r, keep));
    addLabel(scene, `🛕 ${t.name && t.name !== 'Temple' ? t.name : 'Temple'}`, new THREE.Vector3(t.at.x, t.r * 3.8 + 4, -t.at.y), 'temple');
  }

  // ── festival: stall tents on the football ground ───────────────────────────
  const grounds = (world?.areas ?? [])
    .filter((a) => a.type === 'pitch')
    .map((a) => ({ a, poly: a.outline.map(([lng, lat]) => v2(lng, lat)) }))
    .filter((g) => g.poly.length >= 3 && onPlan(centroid(g.poly)));
  const football = grounds.find((g) => /foot|soccer/i.test(`${g.a.sport ?? ''} ${g.a.name ?? ''}`))
    ?? [...grounds].sort((x, y) => Math.abs(THREE.ShapeUtils.area(y.poly)) - Math.abs(THREE.ShapeUtils.area(x.poly)))[0];
  let tentsAt: THREE.Vector3 | null = null;
  if (world?.event && football) {
    scene.add(tentCamp(football.poly, keep));
    const c = centroid(football.poly);
    tentsAt = new THREE.Vector3(c.x, 0, -c.y);
    addLabel(scene, `🎪 VSF Startup Stalls · ${TENT_COUNT} tents`, new THREE.Vector3(c.x, 16, -c.y), 'temple');
  }
  for (const g of grounds) footprints.push(g.poly);

  // ── trees along the main roads and on lawns ────────────────────────────────
  const roads = (world?.roads ?? []).map((r) => ({
    pts: r.path.map(([lng, lat]) => v2(lng, lat)),
    width: (r.lanes ? Math.max(r.lanes * 3.4, 5) : ROAD_WIDTH[r.type]) ?? 5,
  }));
  const blocked = (p: THREE.Vector2) => !onPlan(p, 3) || footprints.some((poly) => pointInPolygon(p, poly)) ||
    roads.some((r) => distToPolyline(p, r.pts) < r.width / 2 + 2);
  const spots: THREE.Vector2[] = (world?.trees ?? []).map(([lng, lat]) => v2(lng, lat)).filter((p) => onPlan(p, 2));
  for (const r of roads) {
    if (r.width < 7) continue; // main roads only: footpaths stay clear for walkers
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1]!, b = r.pts[i]!;
      const len = a.distanceTo(b);
      const dir = b.clone().sub(a).normalize();
      const n = new THREE.Vector2(-dir.y, dir.x);
      for (let s = 9; s < len; s += 18) {
        for (const sideSign of [1, -1]) {
          const p = a.clone().addScaledVector(dir, s).addScaledVector(n, sideSign * (r.width / 2 + 5));
          if (!blocked(p)) spots.push(p);
        }
      }
    }
  }
  for (const a of (world?.areas ?? []).filter((x) => x.type === 'grass' || x.type === 'wood')) {
    const poly = a.outline.map(([lng, lat]) => v2(lng, lat));
    const box = new THREE.Box2().setFromPoints(poly);
    for (let x = box.min.x; x < box.max.x; x += 16) {
      for (let y = box.min.y; y < box.max.y; y += 16) {
        const p = new THREE.Vector2(x + (hash(x, y) - 0.5) * 8, y + (hash(y, x) - 0.5) * 8);
        if (pointInPolygon(p, poly) && !blocked(p)) spots.push(p);
      }
    }
  }
  const treeSpots = spots.slice(0, 1500);
  const treeGroup = treeSpots.length ? trees(treeSpots, keep) : null;
  if (treeGroup) scene.add(treeGroup);
  const treeMeshes = (treeGroup?.children ?? []) as THREE.InstancedMesh[];
  const treeMatrices = treeMeshes.map((m) => treeSpots.map((_, i) => {
    const mm = new THREE.Matrix4();
    m.getMatrixAt(i, mm);
    return mm;
  }));
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Trees standing on the walking route are taken away so the route stays visible. */
  const clearTrees = (pts: THREE.Vector2[]) => {
    treeSpots.forEach((p, i) => {
      const onRoute = pts.length > 1 && distToPolyline(p, pts) < 7;
      treeMeshes.forEach((m, k) => m.setMatrixAt(i, onRoute ? hidden : treeMatrices[k]![i]!));
    });
    for (const m of treeMeshes) m.instanceMatrix.needsUpdate = true;
  };

  // ── route, markers, live dot (replaced when the route changes) ─────────────
  let routeGroup: THREE.Group | null = null;
  let routeDisposables: Array<{ dispose: () => void }> = [];
  const rings: THREE.Mesh[] = [];
  const setRoute: PlanScene['setRoute'] = ({ route = [], origin, destination }) => {
    if (routeGroup) {
      routeGroup.traverse((o) => (o as CSS2DObject).isCSS2DObject && (o as CSS2DObject).element.remove());
      scene.remove(routeGroup);
    }
    routeDisposables.forEach((d) => d.dispose());
    routeDisposables = [];
    rings.length = 0;
    const rk: Keep = (x) => (routeDisposables.push(x), x);
    const g = new THREE.Group();
    routeGroup = g;
    scene.add(g);

    const pts = route.map((p) => fromPlan(p, 1.4));
    clearTrees(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
    if (pts.length > 1) {
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < pts.length; i++) if (pts[i - 1]!.distanceToSquared(pts[i]!) > 1e-6) path.add(new THREE.LineCurve3(pts[i - 1]!, pts[i]!));
      if (path.curves.length) {
        const segs = Math.min(1200, Math.max(32, path.curves.length * 12));
        const halo = new THREE.Mesh(rk(new THREE.TubeGeometry(path, segs, 2.3, 8, false)),
          rk(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthTest: false })));
        halo.renderOrder = 9;
        const tube = new THREE.Mesh(rk(new THREE.TubeGeometry(path, segs, 1.5, 8, false)),
          rk(new THREE.MeshBasicMaterial({ color: '#2563eb', transparent: true, opacity: 1, depthTest: false })));
        tube.renderOrder = 10;
        g.add(halo, tube);
      }
    }
    const marker = (pt: PlanPoint, color: string, text: string, tone: CityLabel['tone']) => {
      const at = fromPlan(pt);
      const pin = new THREE.Mesh(rk(new THREE.CylinderGeometry(1.8, 1.8, 22, 20, 1, true)),
        rk(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide })));
      pin.position.set(at.x, 11, at.z);
      pin.renderOrder = 11;
      const ring = new THREE.Mesh(rk(new THREE.RingGeometry(2.6, 4.4, 32)),
        rk(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false })));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(at.x, 0.6, at.z);
      ring.renderOrder = 12;
      const dot = new THREE.Mesh(rk(new THREE.SphereGeometry(2, 20, 14)), rk(new THREE.MeshBasicMaterial({ color, depthTest: false })));
      dot.position.set(at.x, 2, at.z);
      dot.renderOrder = 13;
      g.add(pin, ring, dot);
      rings.push(ring);
      addLabel(g, text, new THREE.Vector3(at.x, 25, at.z), tone);
    };
    if (origin) marker(origin, '#14b8a6', '📍 You are here', 'you');
    if (destination) marker(destination, '#eab308', '🏁 Destination', 'dest');
  };

  const liveDot = new THREE.Mesh(keep(new THREE.SphereGeometry(2.4, 20, 14)), keep(new THREE.MeshBasicMaterial({ color: '#3b82f6', depthTest: false })));
  liveDot.renderOrder = 14;
  liveDot.visible = false;
  scene.add(liveDot);
  // Live tracking (GPS + steps): a halo ripples out from the dot, and the
  // dot glides to each new position instead of jumping.
  const liveHalo = new THREE.Mesh(
    keep(new THREE.RingGeometry(2.6, 3.4, 40)),
    keep(new THREE.MeshBasicMaterial({ color: '#3b82f6', transparent: true, opacity: 0.6, depthTest: false, side: THREE.DoubleSide })),
  );
  liveHalo.rotation.x = -Math.PI / 2;
  liveHalo.renderOrder = 13;
  liveHalo.visible = false;
  scene.add(liveHalo);
  const liveGoal = new THREE.Vector3();
  const setLive = (p: PlanPoint | null) => {
    const wasVisible = liveDot.visible;
    liveDot.visible = liveHalo.visible = Boolean(p);
    if (!p) return;
    liveGoal.copy(fromPlan(p, 2.4));
    if (!wasVisible) liveDot.position.copy(liveGoal);
  };

  return {
    scene,
    placeLabels,
    setRoute,
    setLive,
    liveAt: () => (liveDot.visible ? liveDot.position : null),
    fromPlan,
    tentsAt,
    tick: (t) => {
      const s = 1 + 0.25 * Math.sin(t * 3);
      for (const r of rings) r.scale.set(s, s, s);
      if (liveDot.visible) {
        liveDot.scale.setScalar(1 + 0.15 * Math.sin(t * 5));
        liveDot.position.lerp(liveGoal, 0.12);
        const k = (t * 0.6) % 1;
        liveHalo.position.set(liveDot.position.x, 0.6, liveDot.position.z);
        liveHalo.scale.setScalar(1 + k * 5);
        (liveHalo.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k);
      }
    },
    dispose: () => {
      setRoute({});
      routeDisposables.forEach((d) => d.dispose());
      disposables.forEach((d) => d.dispose());
      for (const l of placeLabels) l.element.remove();
    },
  };
}

const LABEL_STYLE: Record<CityLabel['tone'], Partial<CSSStyleDeclaration>> = {
  hospital: { background: '#e11d48', color: '#fff', fontSize: '13px' },
  temple: { background: '#f97316', color: '#fff', fontSize: '12px' },
  place: { background: 'rgba(15,23,42,0.8)', color: '#f8fafc', fontSize: '11px' },
  you: { background: '#14b8a6', color: '#fff', fontSize: '13px' },
  dest: { background: '#facc15', color: '#1f2937', fontSize: '13px' },
};

function makeLabel(text: string, tone: CityLabel['tone']) {
  const el = document.createElement('div');
  el.textContent = text;
  Object.assign(el.style, {
    padding: '3px 9px', borderRadius: '999px', fontWeight: '700', whiteSpace: 'nowrap',
    fontFamily: 'system-ui, sans-serif', boxShadow: '0 2px 6px rgba(0,0,0,0.35)', border: '2px solid rgba(255,255,255,0.85)',
    ...LABEL_STYLE[tone],
  });
  const obj = new CSS2DObject(el);
  obj.center.set(0.5, 1); // label sits on top of its point
  return obj;
}

// ── stall tents ──────────────────────────────────────────────────────────────

/**
 * 20 stall tents laid out on a ground: two rows facing each other across a
 * central walkway (four rows on a squarer ground), a red carpet down the
 * walkway and a "VADODARA STARTUP FESTIVAL" arch at its entrance.
 */
function tentCamp(poly: THREE.Vector2[], keep: Keep) {
  const g = new THREE.Group();
  // Long axis of the ground = direction of its longest edge.
  let u = new THREE.Vector2(1, 0);
  let longest = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const d = a.distanceTo(b);
    if (d > longest) [longest, u] = [d, b.clone().sub(a).normalize()];
  }
  const v = new THREE.Vector2(-u.y, u.x);
  const c = centroid(poly);
  const us = poly.map((p) => p.clone().sub(c).dot(u));
  const vs = poly.map((p) => p.clone().sub(c).dot(v));
  const L = Math.max(...us) - Math.min(...us);
  const D = Math.max(...vs) - Math.min(...vs);
  const uMid = (Math.max(...us) + Math.min(...us)) / 2;
  const vMid = (Math.max(...vs) + Math.min(...vs)) / 2;

  // Group in ground-local axes: local x = u, local z = −v (scene z = −north).
  g.position.set(c.x + u.x * uMid + v.x * vMid, 0, -(c.y + u.y * uMid + v.y * vMid));
  g.rotation.y = Math.atan2(u.y, u.x);

  const pairsOfRows = L / D >= 1.6 ? 1 : 2;
  const cols = TENT_COUNT / (pairsOfRows * 2);
  const cellU = (L * 0.86) / cols;
  const bandV = (D * 0.9) / pairsOfRows; // each band = two rows + walkway
  const s = Math.max(3, Math.min(cellU * 0.78, bandV * 0.34, 9.5));
  const aisle = Math.max(4, bandV - 2 * s - 2);

  const carpet = keep(new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.95 }));
  let n = 0;
  for (let band = 0; band < pairsOfRows; band++) {
    const bandCentre = -D * 0.45 + bandV * (band + 0.5);
    const walk = new THREE.Mesh(keep(new THREE.BoxGeometry(L * 0.88, 0.12, Math.min(aisle * 0.4, 3.5))), carpet);
    walk.position.set(0, 0.07, -bandCentre);
    walk.receiveShadow = true;
    g.add(walk);
    for (const sideSign of [-1, 1]) {
      const vRow = bandCentre + sideSign * (aisle / 2 + s / 2);
      for (let i = 0; i < cols; i++) {
        n += 1;
        const tent = stallTent(s, TENT_COLORS[n % TENT_COLORS.length]!, n, keep);
        tent.position.set(-L * 0.43 + cellU * (i + 0.5), 0, -vRow);
        // Front (+z of the tent) faces the walkway.
        tent.rotation.y = sideSign > 0 ? 0 : Math.PI;
        g.add(tent);
      }
    }
    if (band === 0) g.add(festivalArch(aisle + 2, -L * 0.47, -bandCentre, keep));
  }
  return g;
}

function stallTent(s: number, color: string, no: number, keep: Keep) {
  const g = new THREE.Group();
  const white = keep(new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.7 }));
  const canopy = keep(new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide }));
  const pole = keep(new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.6, roughness: 0.35 }));
  const wallH = 2.6;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(keep(geo), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // Floor, back and side walls (front open), corner poles.
  add(new THREE.BoxGeometry(s, 0.15, s), keep(new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 1 })), 0, 0.08, 0);
  add(new THREE.BoxGeometry(s, wallH, 0.08), white, 0, wallH / 2, -s / 2);
  for (const x of [-s / 2, s / 2]) add(new THREE.BoxGeometry(0.08, wallH, s), white, x, wallH / 2, 0);
  for (const x of [-s / 2, s / 2]) for (const z of [-s / 2, s / 2]) add(new THREE.CylinderGeometry(0.07, 0.07, wallH, 6), pole, x, wallH / 2, z);
  // Coloured valance + pyramid canopy roof with a little flag.
  for (const [w, d, x, z] of [[s + 0.1, 0.1, 0, s / 2], [s + 0.1, 0.1, 0, -s / 2], [0.1, s + 0.1, s / 2, 0], [0.1, s + 0.1, -s / 2, 0]] as const) {
    add(new THREE.BoxGeometry(w, 0.45, d), canopy, x, wallH - 0.2, z);
  }
  const roofH = s * 0.42;
  add(new THREE.ConeGeometry(s * 0.74, roofH, 4, 1), canopy, 0, wallH + roofH / 2, 0).rotation.y = Math.PI / 4;
  add(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), pole, 0, wallH + roofH + 0.6, 0);
  const flag = add(new THREE.PlaneGeometry(0.7, 0.4), canopy, 0.35, wallH + roofH + 1, 0);
  flag.castShadow = false;
  // Counter table inside, and the stall sign over the opening.
  add(new THREE.BoxGeometry(s * 0.6, 0.8, 0.6), keep(new THREE.MeshStandardMaterial({ color: '#1e3a8a', roughness: 0.8 })), 0, 0.55, s * 0.18);
  const sign = add(new THREE.PlaneGeometry(s * 0.9, 0.5), keep(new THREE.MeshBasicMaterial({ map: keep(signTexture(`VSF · STALL ${String(no).padStart(2, '0')}`, color)) })), 0, wallH - 0.2, s / 2 + 0.07);
  sign.castShadow = false;
  return g;
}

function festivalArch(width: number, x: number, z: number, keep: Keep) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = Math.PI / 2; // spans the walkway
  const orange = keep(new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.5 }));
  const H = 6.5;
  for (const px of [-width / 2, width / 2]) {
    const p = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, H, 0.8)), orange);
    p.position.set(px, H / 2, 0);
    p.castShadow = true;
    g.add(p);
  }
  const banner = new THREE.Mesh(keep(new THREE.BoxGeometry(width + 1.6, 1.6, 0.3)), [
    orange, orange, orange, orange,
    keep(new THREE.MeshBasicMaterial({ map: keep(signTexture('VADODARA STARTUP FESTIVAL', '#0f172a', '#f97316')) })),
    keep(new THREE.MeshBasicMaterial({ map: keep(signTexture('VADODARA STARTUP FESTIVAL', '#0f172a', '#f97316')) })),
  ]);
  banner.position.set(0, H, 0);
  banner.castShadow = true;
  g.add(banner);
  return g;
}

function signTexture(text: string, bg: string, fg = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = fg;
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 20);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
