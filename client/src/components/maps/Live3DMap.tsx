import { useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import type { CampusFeature } from '@destinofy/shared';
import { loadGoogleMaps, onGoogleAuthFailure } from '@/lib/googleMaps';
import { CAMPUS_KINDS, campusColor, campusFootprint, showPatientLabel } from '@/lib/campus';
import { MAP_THEME } from '@/lib/mapTheme';
import { planCorners, planToLatLng } from '@/lib/geo';
import type { PlanPlacement, PlanPoint } from './PlanOnMap';

/* eslint-disable @typescript-eslint/no-explicit-any */

// "3D Live": Google Photorealistic 3D — the real campus with textured
// buildings, trees and roads — that you can orbit 360°, with a slow fly-around
// tour on open. On top of the real buildings:
//   • the hospital outlined (from the placed floor plan),
//   • the route on the ground, still visible behind buildings,
//   • "You are here" / destination pins,
//   • campus features (temple, playground…) as glowing coloured volumes.
// Look & tour settings: destinofy.map.json → theme.live3d.

interface Props {
  center: { lat: number; lng: number };
  plan?: PlanPlacement | null;
  route?: PlanPoint[];
  origin?: PlanPoint | null;
  destination?: PlanPoint | null;
  campus?: CampusFeature[];
  height?: number | string;
}

const T = MAP_THEME.live3d;

export function Live3DMap({ center, plan, route = [], origin, destination, campus = [], height = 420 }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const libRef = useRef<any>(null);
  const pinLibRef = useRef<any>(null);
  const layerRef = useRef<any[]>([]);
  const [ready, setReady] = useState(false);
  const [touring, setTouring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const target = plan ?? center;

  const camera = () => ({
    center: { lat: target.lat, lng: target.lng, altitude: T.groundAltitudeM },
    range: T.range,
    tilt: T.tilt,
    heading: T.heading,
  });

  const startTour = () => {
    const map = mapRef.current;
    if (!map?.flyCameraAround) return;
    setTouring(true);
    map.flyCameraAround({ camera: camera(), durationMillis: T.tourSeconds * 1000, repeatCount: 1 });
  };

  // Create the 3D map once.
  useEffect(() => {
    let cancelled = false;
    const offAuth = onGoogleAuthFailure(() => setError('Google rejected the Maps API key.'));
    loadGoogleMaps()
      .then(async (maps) => {
        const lib = await maps.importLibrary('maps3d');
        pinLibRef.current = await maps.importLibrary('marker');
        if (cancelled || !hostRef.current) return;
        libRef.current = lib;
        const map = new lib.Map3DElement({ ...camera(), mode: T.mode });
        Object.assign(map.style, { display: 'block', width: '100%', height: '100%' });
        map.addEventListener('gmp-animationend', () => setTouring(false));
        map.addEventListener('gmp-error', () => setError('Google 3D map failed to load for this place.'));
        hostRef.current.append(map);
        mapRef.current = map;
        if (import.meta.env.DEV) (window as any).__destinofyMap3d = map; // browser-automation checks
        setReady(true);
        if (T.autoTour) setTimeout(() => !cancelled && startTour(), 2500);
      })
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
      offAuth();
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Created once; overlays follow data below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Overlays on the real buildings.
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!ready || !map || !lib) return;
    layerRef.current.forEach((el) => el.remove());
    const els: any[] = [];

    if (plan) {
      const ring = [...planCorners(plan), planCorners(plan)[0]].map(([lng, lat]) => ({ lat, lng }));
      els.push(polygon(lib, ring, { fill: T.hospitalFill, stroke: T.hospitalOutline, width: 4 }));
      const toLL = (p: PlanPoint) => planToLatLng(plan, p.x, p.y);
      if (route.length > 1) {
        els.push(polyline(lib, route.map(toLL), MAP_THEME.route.halo, MAP_THEME.route.width + 6));
        els.push(polyline(lib, route.map(toLL), MAP_THEME.route.color, MAP_THEME.route.width + 2));
      }
      if (origin) els.push(pin(lib, toLL(origin), 'You are here', MAP_THEME.markers.origin, 15, pinLibRef.current, '📍'));
      if (destination) els.push(pin(lib, toLL(destination), 'Destination', MAP_THEME.markers.destination, 15, pinLibRef.current, '🏁'));
    }

    for (const f of campus) {
      const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
      const ring = campusFootprint(f).map(([lng, lat]) => ({ lat, lng, altitude: Math.max(f.heightM, 1) }));
      els.push(polygon(lib, ring, { fill: campusColor(f) + T.campusFillAlpha, stroke: k.roof, width: 2, extrudedHeight: true }));
      if (showPatientLabel(f)) els.push(pin(lib, { lat: f.lat, lng: f.lng }, f.name || k.label, k.roof, Math.max(f.heightM, 1) + 6, pinLibRef.current, k.emoji));
    }

    els.forEach((el) => map.append(el));
    layerRef.current = els;
  }, [ready, plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg, route, origin, destination, campus]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative overflow-hidden rounded-2xl border" style={{ height, borderColor: 'rgba(51,65,85,0.6)', background: '#0e1822' }}>
      <div ref={hostRef} className="h-full w-full" />
      {ready && (
        <button
          type="button"
          onClick={() => (touring ? (mapRef.current?.stopCameraAnimation?.(), setTouring(false)) : startTour())}
          className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold shadow-lg"
          style={{ background: touring ? '#14b8a6' : 'rgba(15,32,64,0.9)', color: '#fff' }}
        >
          <RotateCw className={`h-3.5 w-3.5 ${touring ? 'animate-spin' : ''}`} />
          {touring ? 'Stop 360° tour' : '360° tour'}
        </button>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm" style={{ background: '#0e1822', color: '#fca5a5' }}>
          {error}
        </div>
      )}
    </div>
  );
}

// ── maps3d element helpers ─────────────────────────────────────────────────

function polyline(lib: any, path: Array<{ lat: number; lng: number }>, color: string, width: number) {
  const el = new lib.Polyline3DElement({
    altitudeMode: 'CLAMP_TO_GROUND',
    strokeColor: color,
    strokeWidth: width,
    drawsOccludedSegments: true, // keep the route visible behind buildings
  });
  el.path = path;
  return el;
}

function polygon(
  lib: any,
  ring: Array<{ lat: number; lng: number; altitude?: number }>,
  o: { fill: string; stroke: string; width: number; extrudedHeight?: boolean },
) {
  const el = new lib.Polygon3DElement({
    altitudeMode: o.extrudedHeight ? 'RELATIVE_TO_GROUND' : 'CLAMP_TO_GROUND',
    extruded: Boolean(o.extrudedHeight),
    fillColor: o.fill,
    strokeColor: o.stroke,
    strokeWidth: o.width,
    drawsOccludedSegments: true,
  });
  el.path = ring;
  return el;
}

function pin(lib: any, at: { lat: number; lng: number }, label: string, color: string, altitude = 15, pinLib?: any, glyph?: string) {
  const m = new lib.Marker3DElement({
    position: { lat: at.lat, lng: at.lng, altitude },
    altitudeMode: 'RELATIVE_TO_GROUND',
    extruded: true, // a stalk down to the ground
    drawsWhenOccluded: true,
    label,
  });
  // Coloured pin with the place's emoji instead of Google's default red.
  if (pinLib?.PinElement) {
    const p = new pinLib.PinElement({ background: color, borderColor: '#ffffff', glyphText: glyph ?? '', glyphColor: '#ffffff', scale: 1.15 });
    m.append(p);
  }
  return m;
}
