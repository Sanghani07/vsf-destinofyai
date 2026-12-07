import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Crosshair, LocateFixed, Route as RouteIcon, RotateCw } from 'lucide-react';
import { useFloorWorld } from '@/hooks/usePublicNav';
import type { PlanPlacement, PlanPoint } from '../PlanOnMap';
import { buildPlanScene, type PlanScene } from './planScene';

// The visitor's 3D map: only the floor plan's square, as a diorama — real
// buildings, the temple, trees, festival tents — with the route on it.
//
// The model is built once per plan; choosing a destination only swaps the
// route on it, and the camera glides from where it is to a view that starts
// at "You are here" and looks down the route towards the destination. The
// camera is remembered per plan, so moving between the start screen and the
// route screen (two different map components) never jumps.

interface Props {
  venueId: string | undefined;
  floorId: string | undefined;
  plan: PlanPlacement;
  route?: PlanPoint[];
  origin?: PlanPoint | null;
  destination?: PlanPoint | null;
  live?: PlanPoint | null;
  height?: number | string;
}

type View = { pos: THREE.Vector3; target: THREE.Vector3 };
/** Last camera per plan, and the route it was last aimed at. */
const lastViews = new Map<string, View & { routeKey: string }>();

const FLY_MS = 1400;
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

interface Live3D {
  built: PlanScene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  flyTo: (v: View) => void;
  /** The route this camera has been aimed at (saved with the view while drawing). */
  aim: { key: string };
  /** "Follow me": the camera keeps the live dot in the middle while they walk. */
  follow: { on: boolean };
}

export function PlanWorld3D({ venueId, floorId, plan, route = [], origin, destination, live, height = 420 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<Live3D | null>(null);
  const [version, setVersion] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [following, setFollowing] = useState(false);
  const followRef = useRef({ on: false });
  const autoFollowedRef = useRef(false);
  const [imageFailed, setImageFailed] = useState(false);
  const world = useFloorWorld(venueId, floorId);
  // The model waits for the layout (or for it to fail: then the plan alone).
  const ready = world.isSuccess || world.isError;

  const W = plan.widthM, H = plan.heightM;
  const size = Math.max(W, H);
  const planKey = JSON.stringify([plan.url, plan.lat, plan.lng, W, H, plan.headingDeg]);
  const routeKey = JSON.stringify([route, origin, destination]);

  // ── camera goals ───────────────────────────────────────────────────────────
  const at = (p: PlanPoint) => new THREE.Vector3((p.x - 0.5) * W, 0, (p.y - 0.5) * H);
  /** From behind "You are here", looking down the route to the destination. */
  const routeView = (): View => {
    const o = origin ? at(origin) : route[0] ? at(route[0]) : null;
    const d = destination ? at(destination) : route.length > 1 ? at(route[route.length - 1]!) : null;
    if (o && d && o.distanceTo(d) > 1) {
      const L = o.distanceTo(d);
      const dir = d.clone().sub(o).normalize();
      // "You are here" stays in the lower part of the view, the route runs
      // away from it up the screen.
      const dist = THREE.MathUtils.clamp(L * 0.9, 120, 420);
      const target = o.clone().addScaledVector(dir, Math.min(L * 0.5, dist * 0.22));
      const pos = target.clone().addScaledVector(dir, -dist * 0.55).setY(dist * 0.85);
      return { pos, target };
    }
    if (o) return { pos: o.clone().add(new THREE.Vector3(0, 150, 120)), target: o };
    return { pos: new THREE.Vector3(0, size * 0.75, size * 0.6), target: new THREE.Vector3() };
  };
  /** The whole route from above. */
  const overview = (): View => {
    const pts = route.length > 1 ? route.map(at) : [origin, destination].filter(Boolean).map((p) => at(p!));
    if (!pts.length) return routeView();
    const box = new THREE.Box3().setFromPoints(pts);
    const c = box.getCenter(new THREE.Vector3());
    const sz = box.getSize(new THREE.Vector3());
    // Fit both ways: a phone screen is narrow, so the width usually decides.
    const aspect = liveRef.current?.camera.aspect || 0.6;
    const halfFov = THREE.MathUtils.degToRad(45 / 2);
    const need = Math.max(sz.z * 1.3, (sz.x * 1.3) / aspect) + 120;
    const dist = Math.max(160, need / (2 * Math.tan(halfFov)));
    return { pos: c.clone().add(new THREE.Vector3(0, dist * 0.95, dist * 0.3)), target: c };
  };

  // ── build the model (once per plan) ───────────────────────────────────────
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !ready) return;
    let disposed = false;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    const labelRenderer = new CSS2DRenderer();
    Object.assign(labelRenderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.appendChild(labelRenderer.domElement);

    const camera = new THREE.PerspectiveCamera(45, 1, 2, size * 5);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotateSpeed = 0.35;
    controls.minDistance = 50; // zoom-in limited to half of what it was (25 m)
    controls.maxDistance = size * 1.4;
    controls.maxPolarAngle = THREE.MathUtils.degToRad(78);
    controls.screenSpacePanning = false; // pan along the ground
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

    let fly: { from: View; to: View; start: number } | null = null;
    const flyTo = (to: View) => {
      fly = { from: { pos: camera.position.clone(), target: controls.target.clone() }, to, start: performance.now() };
    };
    const follow = followRef.current;
    controls.addEventListener('start', () => {
      fly = null; // the visitor took over (turning / zooming keeps "Follow me")
      if (controls.autoRotate) {
        controls.autoRotate = false;
        setSpinning(false);
      }
    });

    // Where the camera starts: where it was last (same plan), else at "You are here".
    const saved = lastViews.get(planKey);
    const start = saved ?? routeView();
    camera.position.copy(start.pos);
    controls.target.copy(start.target);
    controls.update();

    const resize = () => {
      const { clientWidth: cw, clientHeight: ch } = host;
      if (!cw || !ch) return;
      renderer.setSize(cw, ch);
      labelRenderer.setSize(cw, ch);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const texture = loader.load(plan.url, () => setImageFailed(false), undefined, () => setImageFailed(true));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const built = buildPlanScene({ plan, planImage: texture, world: world.data ?? null });
    const aim = { key: saved?.routeKey ?? '' };
    liveRef.current = { built, camera, controls, flyTo, aim, follow };
    setVersion((v) => v + 1);

    let raf = 0;
    const clock = new THREE.Clock();
    const loop = () => {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      // Hidden copy of the map (the other layout, a closed tab): don't draw.
      if (!host.clientWidth || !host.clientHeight) return;
      if (fly) {
        const k = Math.min(1, (performance.now() - fly.start) / FLY_MS);
        const e = ease(k);
        camera.position.lerpVectors(fly.from.pos, fly.to.pos, e);
        controls.target.lerpVectors(fly.from.target, fly.to.target, e);
        if (k >= 1) fly = null;
      }
      // Follow me: slide the camera with the live dot, keeping its angle and zoom.
      const dot = built.liveAt();
      if (follow.on && dot && !fly) {
        const dx = (dot.x - controls.target.x) * 0.08;
        const dz = (dot.z - controls.target.z) * 0.08;
        controls.target.x += dx;
        controls.target.z += dz;
        camera.position.x += dx;
        camera.position.z += dz;
      }
      // Keep the camera's focus on the plan.
      controls.target.set(
        THREE.MathUtils.clamp(controls.target.x, -W / 2, W / 2),
        0,
        THREE.MathUtils.clamp(controls.target.z, -H / 2, H / 2),
      );
      controls.update();
      built.tick(clock.getElapsedTime());
      // Building names appear as the camera gets close.
      const near = Math.max(260, size * 0.3);
      for (const obj of built.placeLabels) {
        obj.element.style.opacity = String(Math.max(0, Math.min(1, (near - camera.position.distanceTo(obj.position)) / 80)));
      }
      renderer.render(built.scene, camera);
      if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__destinofyPlan3d = { camera, controls };
      labelRenderer.render(built.scene, camera);
      lastViews.set(planKey, { pos: camera.position.clone(), target: controls.target.clone(), routeKey: aim.key });
    };
    loop();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      built.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // free the WebGL context right away (browsers cap them)
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
      liveRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, ready, world.dataUpdatedAt]);

  // ── route: swap it on the model, glide the camera to it ──────────────────
  useEffect(() => {
    const l = liveRef.current;
    if (!l) return;
    l.built.setRoute({ route, origin, destination });
    // A hidden copy (the other page layout) just sits on the route.
    if (!hostRef.current?.clientWidth) {
      const v = routeView();
      l.camera.position.copy(v.pos);
      l.controls.target.copy(v.target);
      return;
    }
    // Already aimed at this route (e.g. the map was reopened): stay put.
    if (l.aim.key === routeKey) return;
    l.aim.key = routeKey;
    // A route: show all of it, from "You are here" to the destination.
    l.flyTo(route.length > 1 ? overview() : routeView());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, version]);

  useEffect(() => {
    liveRef.current?.built.setLive(live ?? null);
    // Once they really start walking (≥ 8 m from the start), follow them.
    const from = origin ?? route[0];
    if (live && from && !autoFollowedRef.current && Math.hypot((live.x - from.x) * W, (live.y - from.y) * H) >= 8) {
      autoFollowedRef.current = true;
      setFollow(true);
    }
  }, [live?.x, live?.y, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFollow = (on: boolean) => {
    followRef.current.on = on;
    setFollowing(on);
    const l = liveRef.current;
    const dot = l?.built.liveAt();
    if (on && l && dot) {
      // Glide in close behind the dot, then keep it centred.
      const off = l.camera.position.clone().sub(l.controls.target);
      const dist = THREE.MathUtils.clamp(off.length(), 90, 220);
      off.setLength(dist);
      if (off.y < dist * 0.5) off.y = dist * 0.6;
      const target = new THREE.Vector3(dot.x, 0, dot.z);
      l.flyTo({ pos: target.clone().add(off), target });
    }
  };

  const toggleSpin = () => {
    const c = liveRef.current?.controls;
    if (!c) return;
    c.autoRotate = !c.autoRotate;
    setSpinning(c.autoRotate);
  };
  const go = (v: View) => {
    setFollow(false);
    liveRef.current?.flyTo(v);
  };

  const btn = 'flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg';
  return (
    <div
      className="relative overflow-hidden rounded-2xl border"
      style={{ height, borderColor: 'rgba(51,65,85,0.6)', background: 'linear-gradient(180deg, #9cc9ec 0%, #dcecf7 60%, #eef4f8 100%)', touchAction: 'none' }}
    >
      <div ref={hostRef} className="absolute inset-0" />
      {!ready && (
        <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold" style={{ color: '#0f172a' }}>
          Building the 3D campus…
        </div>
      )}
      {imageFailed && (
        <p className="absolute left-1/2 top-12 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-semibold" style={{ background: 'rgba(15,23,42,0.85)', color: '#fca5a5' }}>
          The map picture didn't load
        </p>
      )}
      {ready && (
        <div className="absolute bottom-4 left-3 flex flex-wrap gap-2">
          {(origin || route.length > 0) && (
            <button type="button" onClick={() => go(routeView())} className={btn} style={{ background: '#14b8a6', color: '#fff' }}>
              <LocateFixed className="h-3.5 w-3.5" />
              My position
            </button>
          )}
          {live && (
            <button type="button" onClick={() => setFollow(!following)} className={btn}
              style={{ background: following ? '#3b82f6' : 'rgba(15,32,64,0.9)', color: '#fff' }}
              title="Keep the map centred on you while you walk">
              <Crosshair className={`h-3.5 w-3.5 ${following ? 'animate-pulse' : ''}`} />
              {following ? 'Following you' : 'Follow me'}
            </button>
          )}
          {route.length > 1 && (
            <button type="button" onClick={() => go(overview())} className={btn} style={{ background: 'rgba(15,32,64,0.9)', color: '#fff' }}>
              <RouteIcon className="h-3.5 w-3.5" />
              Whole route
            </button>
          )}
          <button type="button" onClick={toggleSpin} className={btn}
            style={{ background: spinning ? '#14b8a6' : 'rgba(15,32,64,0.9)', color: '#fff' }}>
            <RotateCw className={`h-3.5 w-3.5 ${spinning ? 'animate-spin' : ''}`} style={{ animationDuration: '3s' }} />
            360°
          </button>
        </div>
      )}
      <span className="pointer-events-none absolute bottom-0.5 right-2 text-[9px]" style={{ color: 'rgba(15,23,42,0.6)' }}>
        © OpenStreetMap
      </span>
    </div>
  );
}
