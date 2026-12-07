import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CampusFeature } from '@destinofy/shared';
import { GOOGLE_MAP_ID, loadGoogleMaps, onGoogleAuthFailure } from '@/lib/googleMaps';
import { CAMPUS_KINDS, campusColor, campusFootprint, showPatientLabel } from '@/lib/campus';
import { MAP_THEME } from '@/lib/mapTheme';
import { CampusScene } from './campusScene';
import { buildCity, type BuiltCity, type CityWorld } from './city/cityScene';
import { frameOn, offsetLatLng, planCorners, planFootprint, planToLatLng } from '@/lib/geo';
import { createProjectedPlanOverlay, CROP_COLOR, type ProjectedData } from './planProjection';
import type { MapProps } from './PlanOnMap';

type SceneData = ProjectedData & Pick<MapProps, 'campus' | 'selectedCampusId'> & { world?: CityWorld | null };

/* eslint-disable @typescript-eslint/no-explicit-any */

// The real Google Map — Google's look, labels, place cards, Map / Satellite,
// Street View person (360°) — as a tiltable 3D vector map, with:
//   • campus features (buildings, temple, playground…) as 3D blocks drawn
//     with three.js in Google's WebGL layer (depth-tested with Google's own
//     buildings),
//   • the floor plan, route and markers as an HTML layer projected onto the
//     ground (planProjection.ts) — aligned when tilted, never hidden by roofs.
// Labels are Advanced Markers; in admin mode they (and a plan handle) are
// draggable.
//
// If the device can't run the vector map, Google falls back to raster: then
// campus features are flat outlines (the plan layer works in both).

export function PlanOnGoogleMap(props: MapProps) {
  const {
    center, plan, route = [], origin, destination, live, editable, onMove, planOpacity = MAP_THEME.floorPlan.opacity, height = 420,
    campus = [], editableCampus, onCampusMove, onCampusSelect, selectedCampusId, initialTilt = MAP_THEME.googleMap.editorTilt,
    vector: wantVector = MAP_THEME.googleMap.vector, world = null, cropToPlan = false,
  } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<MapCtx | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vector, setVector] = useState<boolean | null>(null);
  const cbRef = useRef({ onMove, onCampusMove, onCampusSelect });
  cbRef.current = { onMove, onCampusMove, onCampusSelect };

  const crop = cropToPlan && Boolean(plan) && !editable;
  const data: SceneData = { plan, route, origin, destination, live, planOpacity: crop ? 1 : planOpacity, campus, selectedCampusId, world, cropToPlan: crop };
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    let cancelled = false;
    const offAuth = onGoogleAuthFailure(() =>
      setError('Google rejected the Maps API key — check the key and that "Maps JavaScript API" is enabled.'),
    );
    loadGoogleMaps()
      .then(async (maps) => {
        const { AdvancedMarkerElement } = await maps.importLibrary('marker');
        if (cancelled || !hostRef.current) return;
        // The placement may have arrived while the Google script loaded.
        const start = dataRef.current.plan ?? center;
        const map = new maps.Map(hostRef.current, {
          center: { lat: start.lat, lng: start.lng },
          zoom: plan ? MAP_THEME.googleMap.zoomWithPlan : MAP_THEME.googleMap.zoom,
          mapTypeId: MAP_THEME.googleMap.mapType,
          // No tilt/heading here: they're applied once the vector map is ready
          // (setting them earlier makes Google warn about raster 45° imagery).
          mapId: GOOGLE_MAP_ID || 'DEMO_MAP_ID',
          // Vector = tilt/rotate + WebGL 3D layer; raster = Google's standard flat map.
          renderingType: wantVector ? maps.RenderingType.VECTOR : maps.RenderingType.RASTER,
          mapTypeControl: !(cropToPlan && plan),
          streetViewControl: MAP_THEME.googleMap.streetView && !(cropToPlan && plan), // yellow person → 360° Street View
          fullscreenControl: true,
          zoomControl: true,
          rotateControl: true,
          clickableIcons: true,
          gestureHandling: 'greedy',
          ...(wantVector ? { tiltInteractionEnabled: true, headingInteractionEnabled: true } : {}),
        });
        // Dev only: lets browser-automation checks drive the camera.
        if (import.meta.env.DEV) (window as any).__destinofyMap = map;
        const ctx = new MapCtx(maps, map, AdvancedMarkerElement, start, dataRef, cbRef);
        ctxRef.current = ctx;
        maps.event.addListenerOnce(map, 'idle', () => {
          const isVector = map.getRenderingType?.() === maps.RenderingType.VECTOR;
          if (cancelled) return;
          setVector(isVector);
          if (isVector && initialTilt) map.moveCamera({ tilt: initialTilt });
          ctx.start(isVector);
          ctx.refresh(editable, editableCampus);
        });
      })
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
      offAuth();
      ctxRef.current?.destroy();
      ctxRef.current = null;
    };
    // Created once; data changes go through refresh().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    ctxRef.current?.refresh(editable, editableCampus);
  }, [plan?.url, plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg, route, origin, destination, live, planOpacity, campus, selectedCampusId, editable, editableCampus, world]);

  useEffect(() => {
    if (!plan) ctxRef.current?.map.panTo({ lat: center.lat, lng: center.lng });
  }, [center.lat, center.lng, plan]); // eslint-disable-line react-hooks/exhaustive-deps

  // Frame the hospital so the floor plan fills the map: once the placement
  // arrives (it can come after the map opened), again once its traced
  // building outline is ready (tighter than the whole sheet).
  const framed = useRef<'none' | 'sheet' | 'outline'>('none');
  useEffect(() => {
    const map = ctxRef.current?.map;
    const want = plan?.outline?.length ? 'outline' : 'sheet';
    if (!plan || !map || editable || framed.current === want || framed.current === 'outline') return;
    framed.current = want;
    const div: HTMLElement = map.getDiv();
    const cam = frameOn(crop ? planFootprint({ ...plan, outline: null }) : planFootprint(plan), div.clientWidth, div.clientHeight, map.getTilt?.() ?? 0, crop ? 1.02 : undefined);
    map.moveCamera({ center: cam.center, zoom: cam.zoom });
  }, [plan?.lat, plan?.lng, plan?.outline, vector]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cropped: keep the camera on the plan (no panning off to the rest of the city).
  useEffect(() => {
    const map = ctxRef.current?.map;
    if (!map) return;
    if (!crop || !plan) {
      map.setOptions({ restriction: null });
      return;
    }
    const pts = planFootprint(plan);
    const lats = pts.map((q) => q.lat), lngs = pts.map((q) => q.lng);
    map.setOptions({
      restriction: {
        latLngBounds: { south: Math.min(...lats), north: Math.max(...lats), west: Math.min(...lngs), east: Math.max(...lngs) },
        strictBounds: false,
      },
    });
  }, [crop, plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg, vector]); // eslint-disable-line react-hooks/exhaustive-deps

  const tiltTo = (tilt: number) => ctxRef.current?.map.moveCamera({ tilt, heading: tilt ? 25 : 0 });

  return (
    <div className="relative overflow-hidden rounded-2xl border" style={{ height, borderColor: 'rgba(51,65,85,0.6)', ...(crop ? { background: CROP_COLOR } : {}) }}>
      <div ref={hostRef} className="h-full w-full" />
      {vector && (
        <div className="absolute bottom-24 left-2.5 flex flex-col overflow-hidden rounded-sm bg-white text-xs font-medium shadow-md" style={{ color: '#3c4043' }}>
          <button type="button" onClick={() => tiltTo(MAP_THEME.googleMap.tiltButton3d)} className="px-2.5 py-1.5 hover:bg-gray-100" title="Tilt into 3D">3D</button>
          <button type="button" onClick={() => tiltTo(0)} className="border-t px-2.5 py-1.5 hover:bg-gray-100" title="Look straight down">2D</button>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm"
          style={{ background: '#0e1822', color: '#fca5a5' }}>
          {error}
        </div>
      )}
    </div>
  );
}

// ── Map context: 3D layer, labels, handles, raster fallback ─────────────────

type Callbacks = { current: Pick<MapProps, 'onMove' | 'onCampusMove' | 'onCampusSelect'> };

class MapCtx {
  private webgl: any = null;
  private scene: CampusScene | null = null;
  // Realistic campus models (buildings, temple, grounds, trees, hospital shell).
  private city: BuiltCity | null = null;
  private cityKey = '';
  private cityWorld: CityWorld | null = null;
  private worldLabels: any[] = [];
  private camera = new THREE.PerspectiveCamera();
  private renderer: THREE.WebGLRenderer | null = null;
  private planLayer: any = null;
  private polygons: any[] = [];
  private labels = new Map<string, any>();
  private planHandle: any = null;
  private isVector = false;

  constructor(
    private maps: any,
    readonly map: any,
    private Marker: any,
    private anchor: { lat: number; lng: number },
    private dataRef: { current: SceneData },
    private cb: Callbacks,
  ) {}

  start(isVector: boolean) {
    this.isVector = isVector;
    if (isVector) {
      const ov = new this.maps.WebGLOverlayView();
      ov.onAdd = () => {
        this.scene = new CampusScene(this.anchor);
        this.scene.update(this.dataRef.current.campus ?? [], this.dataRef.current.selectedCampusId);
        this.rebuildCity();
      };
      ov.onContextRestored = ({ gl }: any) => {
        this.renderer = new THREE.WebGLRenderer({ canvas: gl.canvas, context: gl, ...gl.getContextAttributes() });
        this.renderer.autoClear = false;
      };
      ov.onDraw = ({ transformer }: any) => {
        if (!this.renderer || !this.scene) return;
        const m = transformer.fromLatLngAltitude({ lat: this.anchor.lat, lng: this.anchor.lng, altitude: 0 });
        this.camera.projectionMatrix = new THREE.Matrix4().fromArray(m);
        this.renderer.render(this.city?.scene ?? this.scene.scene, this.camera);
        this.renderer.resetState();
      };
      ov.onContextLost = () => {
        this.renderer = null;
      };
      // Google calls this on setMap(null) (map closed) — required, or it throws.
      ov.onRemove = () => {
        this.disposeCity();
        this.scene?.dispose();
        this.scene = null;
        this.renderer = null;
      };
      ov.setMap(this.map);
      this.webgl = ov;
    }
    this.planLayer = createProjectedPlanOverlay(this.maps, this.map, this.dataRef);
  }

  refresh(editable?: boolean, editableCampus?: boolean) {
    const d = this.dataRef.current;
    if (this.isVector) {
      this.scene?.update(d.campus ?? [], d.selectedCampusId);
      if (this.scene) this.rebuildCity();
      this.webgl?.requestRedraw();
    } else {
      this.drawPolygons(d.campus ?? [], d.selectedCampusId);
    }
    this.planLayer?.draw();
    this.syncLabels(d.campus ?? [], Boolean(editableCampus), d.selectedCampusId);
    this.syncPlanHandle(Boolean(editable));
  }

  destroy() {
    this.webgl?.setMap(null);
    this.disposeCity();
    this.scene?.dispose();
    this.planLayer?.setMap(null);
    this.polygons.forEach((p) => p.setMap(null));
    this.labels.forEach((m) => (m.map = null));
    if (this.planHandle) this.planHandle.map = null;
  }

  /** (Re)builds the realistic models when the world, plan or campus changed. */
  private rebuildCity() {
    const d = this.dataRef.current;
    const key = JSON.stringify([d.plan && [d.plan.lat, d.plan.lng, d.plan.widthM, d.plan.heightM, d.plan.headingDeg, d.plan.outline?.length ?? 0], (d.campus ?? []).map((f) => f.id)]);
    if (d.world === this.cityWorld && key === this.cityKey) return;
    this.disposeCity();
    this.cityWorld = d.world ?? null;
    this.cityKey = key;
    if (!d.world) return;
    const planRect = d.plan ? planCorners(d.plan).map(([lng, lat]) => ({ lat, lng })) : undefined;
    const hospitalOutline = d.plan?.outline?.map(([x, y]) => planToLatLng(d.plan!, x, y));
    const city = buildCity(d.world, { anchor: this.anchor, overlay: true, planRect, hospitalOutline, campus: d.campus });
    // City models are y-up; Google's WebGL frame is z-up (x east, y north).
    const root = new THREE.Group();
    [...city.scene.children].forEach((c) => root.add(c));
    root.rotation.x = Math.PI / 2;
    city.scene.add(root);
    this.city = city;
    // Name labels floating above the models (Google markers stay crisp).
    this.worldLabels = city.labels.map((l) => {
      const ll = offsetLatLng(this.anchor.lat, this.anchor.lng, l.position.x, -l.position.z);
      return new this.Marker({
        map: this.map,
        position: { lat: ll.lat, lng: ll.lng, altitude: l.position.y },
        content: labelEl(l.text, l.tone === 'hospital' || l.tone === 'temple', false, l.tone),
      });
    });
    this.webgl?.requestRedraw();
  }

  private disposeCity() {
    this.worldLabels.forEach((m) => (m.map = null));
    this.worldLabels = [];
    this.city?.dispose();
    this.city = null;
  }

  private drawPolygons(campus: CampusFeature[], selectedId?: string | null) {
    this.polygons.forEach((p) => p.setMap(null));
    this.polygons = campus.map((f) => {
      const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
      return new this.maps.Polygon({
        map: this.map,
        paths: campusFootprint(f).map(([lng, lat]) => ({ lat, lng })),
        fillColor: campusColor(f),
        fillOpacity: 0.8,
        strokeColor: f.id === selectedId ? '#14b8a6' : k.roof,
        strokeWeight: f.id === selectedId ? 3 : 1.5,
        clickable: false,
      });
    });
  }

  private syncLabels(campus: CampusFeature[], editable: boolean, selectedId?: string | null) {
    const seen = new Set<string>();
    for (const f of campus) {
      if (!editable && !showPatientLabel(f)) continue;
      seen.add(f.id);
      const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
      let m = this.labels.get(f.id);
      if (!m) {
        m = new this.Marker({ map: this.map, content: document.createElement('div') });
        m.addListener('drag', (e: any) => this.cb.current.onCampusMove?.(f.id, e.latLng.lat(), e.latLng.lng()));
        m.addListener('dragend', (e: any) => this.cb.current.onCampusMove?.(f.id, e.latLng.lat(), e.latLng.lng()));
        m.addEventListener('gmp-click', () => this.cb.current.onCampusSelect?.(f.id));
        this.labels.set(f.id, m);
      }
      // Patients: labels float above the roof so they read well when tilted.
      // Editing: on the ground — Google can't drag a marker with an altitude
      // (setting gmpDraggable then throws), so clear draggable before raising.
      if (!editable) m.gmpDraggable = false;
      const raised = this.isVector && !editable;
      m.position = { lat: f.lat, lng: f.lng, ...(raised ? { altitude: f.heightM + 3 } : {}) };
      m.gmpDraggable = editable;
      m.gmpClickable = editable;
      m.content = labelEl(`${k.emoji} ${f.name || k.label}`, f.id === selectedId, editable);
    }
    for (const [id, m] of this.labels) {
      if (!seen.has(id)) {
        m.map = null;
        this.labels.delete(id);
      }
    }
  }

  private syncPlanHandle(editable: boolean) {
    const p = this.dataRef.current.plan;
    if (!editable || !p) {
      if (this.planHandle) this.planHandle.map = null;
      this.planHandle = null;
      return;
    }
    if (!this.planHandle) {
      this.planHandle = new this.Marker({ map: this.map, gmpDraggable: true, content: handleEl(), title: 'Drag to move the floor plan' });
      const move = (e: any) => this.cb.current.onMove?.(e.latLng.lat(), e.latLng.lng());
      this.planHandle.addListener('drag', move);
      this.planHandle.addListener('dragend', move);
    }
    this.planHandle.position = { lat: p.lat, lng: p.lng };
  }
}

function labelEl(text: string, selected: boolean, editable: boolean, tone?: string) {
  const accent = tone === 'hospital' ? '#e11d48' : tone === 'temple' ? '#f59e0b' : selected ? '#14b8a6' : null;
  const el = document.createElement('div');
  el.textContent = text;
  Object.assign(el.style, {
    padding: '3px 8px',
    borderRadius: '999px',
    font: '600 12px system-ui, sans-serif',
    whiteSpace: 'nowrap',
    background: accent ?? 'rgba(255,255,255,0.95)',
    color: accent ? '#fff' : '#1f2937',
    boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
    border: accent ? '2px solid #fff' : '1px solid rgba(0,0,0,0.1)',
    cursor: editable ? 'grab' : 'default',
    transform: 'translateY(-4px)',
  });
  return el;
}

function handleEl() {
  const el = document.createElement('div');
  Object.assign(el.style, {
    width: '26px', height: '26px', borderRadius: '50%', background: '#14b8a6',
    border: '3px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,0.5)', cursor: 'grab',
    transform: 'translateY(13px)', // centre the dot on the point
  });
  return el;
}
