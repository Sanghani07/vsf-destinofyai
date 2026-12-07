import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { Locate, RotateCw } from 'lucide-react';
import type { CampusFeature } from '@destinofy/shared';
import { useVenueWorld } from '@/hooks/usePublicNav';
import { MAP_THEME } from '@/lib/mapTheme';
import { buildCity, type CityLabel } from './cityScene';

// "3D City": a game-style 3D world of the real campus (OpenStreetMap layout)
// — orbit 360° (auto-rotates until you drag), zoom, tilt — with the route and
// GTA-style beacons for "You are here" and the destination.

interface Props {
  venueId: string | undefined;
  center: { lat: number; lng: number };
  hospitalAt?: { lat: number; lng: number } | null;
  route?: Array<{ lat: number; lng: number }>;
  you?: { lat: number; lng: number } | null;
  dest?: { lat: number; lng: number } | null;
  campus?: CampusFeature[];
  height?: number | string;
}

const C = MAP_THEME.city;

const LABEL_STYLE: Record<CityLabel['tone'], Partial<CSSStyleDeclaration>> = {
  hospital: { background: '#e11d48', color: '#fff', fontSize: '13px' },
  temple: { background: '#f59e0b', color: '#fff', fontSize: '13px' },
  place: { background: 'rgba(15,23,42,0.78)', color: '#f8fafc', fontSize: '11px' },
  you: { background: '#14b8a6', color: '#fff', fontSize: '13px' },
  dest: { background: '#facc15', color: '#1f2937', fontSize: '13px' },
};

export function GameCity({ venueId, center, hospitalAt, route, you, dest, campus, height = 420 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const homeRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const [spinning, setSpinning] = useState(true);
  const world = useVenueWorld(venueId);

  const key = JSON.stringify([world.dataUpdatedAt, hospitalAt, route, you, dest, campus?.length]);

  useEffect(() => {
    const host = hostRef.current;
    const w = world.data;
    if (!host || !w) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = C.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const labelRenderer = new CSS2DRenderer();
    Object.assign(labelRenderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.appendChild(labelRenderer.domElement);

    const city = buildCity(w, { anchor: center, hospitalAt, campus, route, you, dest });
    const placeLabels: Array<{ obj: CSS2DObject; el: HTMLDivElement }> = [];
    for (const l of city.labels) {
      const el = document.createElement('div');
      el.textContent = l.text;
      Object.assign(el.style, {
        padding: '3px 9px', borderRadius: '999px', fontWeight: '700', whiteSpace: 'nowrap',
        fontFamily: 'system-ui, sans-serif', boxShadow: '0 2px 6px rgba(0,0,0,0.35)', border: '2px solid rgba(255,255,255,0.85)',
        ...LABEL_STYLE[l.tone],
      });
      const obj = new CSS2DObject(el);
      obj.position.copy(l.position);
      city.scene.add(obj);
      if (l.tone === 'place') placeLabels.push({ obj, el });
    }

    const camera = new THREE.PerspectiveCamera(50, 1, 1, 6000);
    const target = city.focus.lengthSq() ? city.focus.clone() : new THREE.Vector3();
    camera.position.set(target.x + C.cameraDistance * 0.6, C.cameraHeight, target.z + C.cameraDistance * 0.8);
    homeRef.current = { pos: camera.position.clone(), target: target.clone() };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = true;
    controls.autoRotateSpeed = C.autoRotateSpeed;
    controls.minDistance = 30;
    controls.maxDistance = 1100;
    controls.maxPolarAngle = THREE.MathUtils.degToRad(82); // stay above ground
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
      setSpinning(false);
    });
    controlsRef.current = controls;
    setSpinning(true);

    const resize = () => {
      const { clientWidth: cw, clientHeight: ch } = host;
      renderer.setSize(cw, ch);
      labelRenderer.setSize(cw, ch);
      camera.aspect = cw / Math.max(ch, 1);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    let raf = 0;
    const clock = new THREE.Clock();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      city.tick(clock.getElapsedTime());
      // Game-style label LOD: place names fade in as the camera gets close.
      for (const { obj, el } of placeLabels) {
        const d = camera.position.distanceTo(obj.position);
        el.style.opacity = String(Math.max(0, Math.min(1, (C.labelDistance - d) / 60)));
      }
      renderer.render(city.scene, camera);
      labelRenderer.render(city.scene, camera);
    };
    loop();
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__destinofyCity = { camera, controls };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      city.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      labelRenderer.domElement.remove();
      controlsRef.current = null;
    };
    // Rebuilt when the data that shapes the city changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, world.data]);

  const toggleSpin = () => {
    const c = controlsRef.current;
    if (!c) return;
    c.autoRotate = !c.autoRotate;
    setSpinning(c.autoRotate);
  };
  const resetView = () => {
    const c = controlsRef.current;
    const home = homeRef.current;
    if (!c || !home) return;
    c.object.position.copy(home.pos);
    c.target.copy(home.target);
    c.autoRotate = true;
    setSpinning(true);
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border" style={{ height, borderColor: 'rgba(51,65,85,0.6)', background: '#bcd7ea' }}>
      <div ref={hostRef} className="absolute inset-0" />
      {world.isLoading && (
        <div className="absolute inset-0 flex items-center justify-center text-sm font-semibold" style={{ color: '#0f172a' }}>
          Building the 3D campus…
        </div>
      )}
      {world.isError && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm" style={{ background: '#0e1822', color: '#fca5a5' }}>
          Couldn't load the campus layout right now — try again in a minute.
        </div>
      )}
      {world.data && (
        <div className="absolute bottom-3 left-3 flex gap-2">
          <button type="button" onClick={toggleSpin}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg"
            style={{ background: spinning ? '#14b8a6' : 'rgba(15,32,64,0.9)', color: '#fff' }}>
            <RotateCw className={`h-3.5 w-3.5 ${spinning ? 'animate-spin' : ''}`} style={{ animationDuration: '3s' }} />
            360°
          </button>
          <button type="button" onClick={resetView}
            className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg"
            style={{ background: 'rgba(15,32,64,0.9)', color: '#fff' }}>
            <Locate className="h-3.5 w-3.5" />
            Reset view
          </button>
        </div>
      )}
      <span className="pointer-events-none absolute bottom-1 right-2 text-[10px]" style={{ color: 'rgba(15,23,42,0.7)' }}>
        Layout © OpenStreetMap contributors
      </span>
    </div>
  );
}
