import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFloorWorld } from '@/hooks/usePublicNav';
import type { PlanGeo } from '@/lib/geo';
import type { PlanPoint } from '@/components/maps/PlanOnMap';
import { buildPlanScene } from '@/components/maps/city/planScene';

// Full-screen 3D campus behind the visitor's event home: the real buildings,
// temple and festival tents, the camera slowly circling the visitor's live
// position (GPS when available, else the QR they scanned). Purely
// decorative — no touch handling, drawn at the opacity the page sets.

interface Props {
  venueId: string;
  floorId: string;
  plan: PlanGeo & { url: string };
  /** Where the visitor is (plan fractions). */
  at: PlanPoint;
  opacity?: number;
}

export function EventBackdrop3D({ venueId, floorId, plan, at, opacity = 0.5 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const world = useFloorWorld(venueId, floorId);
  const ready = world.isSuccess || world.isError;
  const atRef = useRef(at);
  atRef.current = at;
  const setAtRef = useRef<((p: PlanPoint) => void) | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !ready) return;
    let disposed = false;
    const W = plan.widthM, H = plan.heightM;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const camera = new THREE.PerspectiveCamera(50, 1, 2, Math.max(W, H) * 5);
    const resize = () => {
      const { clientWidth: cw, clientHeight: ch } = host;
      if (!cw || !ch) return;
      renderer.setSize(cw, ch);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const texture = loader.load(plan.url);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const built = buildPlanScene({ plan, planImage: texture, world: world.data ?? null });

    const toScene = (p: PlanPoint) => new THREE.Vector3((p.x - 0.5) * W, 0, (p.y - 0.5) * H);
    const target = toScene(atRef.current);
    let goal = target.clone();
    setAtRef.current = (p) => {
      goal = toScene(p);
      built.setRoute({ origin: p });
    };
    built.setRoute({ origin: atRef.current });

    let raf = 0;
    const clock = new THREE.Clock();
    const loop = () => {
      if (disposed) return;
      raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      const t = clock.getElapsedTime();
      target.lerp(goal, 0.03); // glide when the live position moves
      // Slow circle around the point between the visitor and the festival
      // tents (when they're near enough), so both are always in the picture.
      const tents = built.tentsAt;
      const near = tents && tents.distanceTo(target) < 600;
      const look = near ? target.clone().lerp(tents, 0.5) : target;
      const r = near ? Math.max(220, tents.distanceTo(target) * 0.9) : 260;
      const a = t * 0.06;
      camera.position.set(look.x + Math.sin(a) * r, r * 0.55, look.z + Math.cos(a) * r);
      camera.lookAt(look);
      built.tick(t);
      renderer.render(built.scene, camera);
    };
    loop();

    return () => {
      disposed = true;
      setAtRef.current = null;
      cancelAnimationFrame(raf);
      ro.disconnect();
      built.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, plan.url, plan.lat, plan.lng, plan.widthM, plan.heightM, plan.headingDeg, world.dataUpdatedAt]);

  useEffect(() => {
    setAtRef.current?.(at);
  }, [at.x, at.y]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={hostRef}
      aria-hidden
      className="pointer-events-none fixed inset-0 transition-opacity duration-1000"
      style={{ opacity: ready ? opacity : 0 }}
    />
  );
}
