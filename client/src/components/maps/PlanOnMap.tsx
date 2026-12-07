import { useEffect, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type ImageSource, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Box, Layers, Map as MapIcon, Satellite } from 'lucide-react';
import type { CampusFeature } from '@destinofy/shared';
import { frameOn, planCorners, planFootprint, planToLatLng, type PlanGeo } from '@/lib/geo';
import { CAMPUS_KINDS, campusFootprint } from '@/lib/campus';
import { MAP_THEME } from '@/lib/mapTheme';
import { MapLibreCity } from './city/maplibreCity';
import { CROP_COLOR } from './planProjection';

// One map with the hospital floor plan laid over the building and the route
// on top. Free, no API key: MapLibre GL with OpenFreeMap streets (3D
// buildings when tilted) and Esri World Imagery for satellite/hybrid.
//
// The plan is pinned to the ground by its four corners (centre + size in
// metres + compass heading), so it stays aligned when the map is rotated or
// tilted into 3D. Points on the plan are fractions of the image (x right,
// y down) — the same convention as route waypoints and QR locations.

export interface PlanPlacement extends PlanGeo {
  url: string;
  /** Outer outline of the drawn building (plan fractions) — the 3D hospital walls follow it. */
  outline?: Array<[number, number]> | null;
}

export interface PlanPoint {
  x: number;
  y: number;
}

type Base = 'streets' | 'satellite' | 'hybrid';

const STREETS_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const ESRI_ATTRIBUTION = 'Imagery © <a href="https://www.esri.com">Esri</a>, Maxar, Earthstar Geographics';

// Esri has no real photos past z18 in many places (Vadodara included) and
// serves a "Map data not yet available" tile instead; capping the source
// makes MapLibre enlarge the z18 photos when zooming in further.
const IMAGERY_MAXZOOM = 18;

function rasterStyle(withLabels: boolean): StyleSpecification {
  return {
    version: 8,
    sources: {
      imagery: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: IMAGERY_MAXZOOM,
        attribution: ESRI_ATTRIBUTION,
      },
      ...(withLabels
        ? {
            labels: {
              type: 'raster' as const,
              tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
              tileSize: 256,
              maxzoom: IMAGERY_MAXZOOM,
            },
          }
        : {}),
    },
    layers: [
      { id: 'imagery', type: 'raster', source: 'imagery' },
      ...(withLabels ? [{ id: 'labels', type: 'raster' as const, source: 'labels' }] : []),
    ],
  };
}

const styleFor = (base: Base): string | StyleSpecification =>
  base === 'streets' ? STREETS_STYLE : rasterStyle(base === 'hybrid');

const BASES: Array<{ id: Base; label: string; icon: JSX.Element }> = [
  { id: 'streets', label: 'Map', icon: <MapIcon className="h-3.5 w-3.5" /> },
  { id: 'satellite', label: 'Satellite', icon: <Satellite className="h-3.5 w-3.5" /> },
  { id: 'hybrid', label: 'Hybrid', icon: <Layers className="h-3.5 w-3.5" /> },
];

export interface MapProps {
  /** Map centre when there's no plan placement (the venue pin). */
  center: { lat: number; lng: number };
  plan?: PlanPlacement | null;
  route?: PlanPoint[];
  origin?: PlanPoint | null;
  destination?: PlanPoint | null;
  live?: PlanPoint | null;
  /** Admin mode: a handle on the plan centre can be dragged; onMove reports it. */
  editable?: boolean;
  onMove?: (lat: number, lng: number) => void;
  planOpacity?: number;
  height?: number | string;
  initialBase?: Base;
  /** Buildings / temple / playground… around the hospital, drawn in 3D. */
  campus?: CampusFeature[];
  /** Admin mode: campus features can be dragged / selected. */
  editableCampus?: boolean;
  onCampusMove?: (id: string, lat: number, lng: number) => void;
  onCampusSelect?: (id: string) => void;
  selectedCampusId?: string | null;
  /** Open tilted into 3D (patients) or straight down (admin editors). */
  initialTilt?: number;
  /** Google vector map (tilt, 3D blocks). Defaults to theme.googleMap.vector. */
  vector?: boolean;
  /** Real campus layout → realistic 3D buildings / temple / grounds / trees around the plan. */
  world?: import('./city/cityScene').CityWorld | null;
  /** Visitors: show only the floor plan's square — the city around it is hidden and panning stays on the plan. */
  cropToPlan?: boolean;
}

type Drawn = Pick<MapProps, 'plan' | 'route' | 'origin' | 'destination' | 'live' | 'planOpacity' | 'campus' | 'selectedCampusId' | 'world' | 'center' | 'cropToPlan'>;

export function PlanOnMap({
  center, plan, route = [], origin, destination, live, editable, onMove, planOpacity = MAP_THEME.floorPlan.opacity,
  height = 420, initialBase = MAP_THEME.freeMap.base, campus = [], selectedCampusId, initialTilt = 0, world = null, cropToPlan = false,
}: MapProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const cityRef = useRef<MapLibreCity | null>(null);
  const handleRef = useRef<maplibregl.Marker | null>(null);
  const [base, setBase] = useState<Base>(initialBase);
  const [tilted, setTilted] = useState(initialTilt > 0);
  const [error, setError] = useState<string | null>(null);

  const crop = cropToPlan && Boolean(plan) && !editable;
  const shownOpacity = crop ? 1 : planOpacity;
  const drawnRef = useRef<Drawn>({ plan, route, origin, destination, live, planOpacity: shownOpacity, campus, selectedCampusId, world, center, cropToPlan: crop });
  drawnRef.current = { plan, route, origin, destination, live, planOpacity: shownOpacity, campus, selectedCampusId, world, center, cropToPlan: crop };
  const redraw = (map: maplibregl.Map) => {
    const d = drawnRef.current;
    drawOverlay(map, d);
    // The style's own grey 3D blocks would clash with the realistic models.
    if (d.world) {
      for (const l of map.getStyle().layers ?? []) {
        if (l.type === 'fill-extrusion' && l.id !== 'campus') map.setLayoutProperty(l.id, 'visibility', 'none');
      }
    }
    cityRef.current?.sync({ world: d.world, anchor: d.plan ?? d.center, plan: d.plan, campus: d.campus }, 'route');
  };
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  // Create the map once.
  useEffect(() => {
    if (!hostRef.current) return;
    const start = plan ?? center;
    const map = new maplibregl.Map({
      container: hostRef.current,
      style: styleFor(initialBase),
      center: [start.lng, start.lat],
      zoom: MAP_THEME.freeMap.zoom,
      pitch: initialTilt,
      maxZoom: 21,
      maxPitch: 70,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.FullscreenControl(), 'top-right');
    cityRef.current = new MapLibreCity(map);
    // Every style load (first one and each base switch) wipes custom layers.
    map.on('style.load', () => redraw(map));
    map.on('error', (e) => {
      // Tile hiccups are routine; only report when the base style itself fails.
      if (!map.isStyleLoaded() && e.error?.message) setError('Could not load the map — check the internet connection');
    });
    mapRef.current = map;
    return () => {
      handleRef.current?.remove();
      cityRef.current?.destroy();
      cityRef.current = null;
      map.remove();
      mapRef.current = null;
    };
    // Created once; later prop changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Base switch.
  useEffect(() => {
    mapRef.current?.setStyle(styleFor(base));
  }, [base]);

  // Redraw plan / route / markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // isStyleLoaded() is false while tiles load; redraw once the map settles
    // rather than dropping the change (style.load covers the very first draw).
    if (map.isStyleLoaded()) redraw(map);
    else map.once('idle', () => mapRef.current === map && redraw(map));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.url, plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg, route, origin, destination, live, planOpacity, campus, selectedCampusId, world, crop]);

  // Draggable centre handle in admin mode.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!editable || !plan) {
      handleRef.current?.remove();
      handleRef.current = null;
      return;
    }
    if (!handleRef.current) {
      const el = document.createElement('div');
      Object.assign(el.style, {
        width: '26px', height: '26px', borderRadius: '50%', background: '#14b8a6',
        border: '3px solid #fff', boxShadow: '0 2px 6px rgba(0,0,0,0.5)', cursor: 'grab',
      });
      el.title = 'Drag to move the floor plan';
      handleRef.current = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat([plan.lng, plan.lat])
        .addTo(map)
        .on('drag', () => {
          const ll = handleRef.current!.getLngLat();
          onMoveRef.current?.(ll.lat, ll.lng);
        });
    } else {
      handleRef.current.setLngLat([plan.lng, plan.lat]);
    }
  }, [editable, plan]);

  // Re-centre when the venue changes and there's no plan to centre on.
  useEffect(() => {
    if (mapRef.current && !plan) mapRef.current.easeTo({ center: [center.lng, center.lat] });
  }, [center.lat, center.lng, plan]); // eslint-disable-line react-hooks/exhaustive-deps

  // Frame the hospital so the floor plan fills the map: once the placement
  // arrives (it can come after the map opened), again once its traced
  // building outline is ready (tighter than the whole sheet).
  const framed = useRef<'none' | 'sheet' | 'outline'>('none');
  useEffect(() => {
    const map = mapRef.current;
    const want = plan?.outline?.length ? 'outline' : 'sheet';
    if (!plan || !map || editable || framed.current === want || framed.current === 'outline') return;
    framed.current = want;
    const el = map.getContainer();
    // MapLibre tiles are 512 px, Google's 256 px: same view is one zoom level lower here.
    const cam = frameOn(crop ? planFootprint({ ...plan, outline: null }) : planFootprint(plan), el.clientWidth, el.clientHeight, map.getPitch(), crop ? 1.02 : undefined);
    map.jumpTo({ center: [cam.center.lng, cam.center.lat], zoom: cam.zoom - 1 });
  }, [plan?.lat, plan?.lng, plan?.outline]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cropped: keep the camera on the plan.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!crop || !plan) {
      map.setMaxBounds(null);
      return;
    }
    const pts = planFootprint(plan);
    const lats = pts.map((q) => q.lat), lngs = pts.map((q) => q.lng);
    const padLat = (Math.max(...lats) - Math.min(...lats)) * 0.15, padLng = (Math.max(...lngs) - Math.min(...lngs)) * 0.15;
    map.setMaxBounds([[Math.min(...lngs) - padLng, Math.min(...lats) - padLat], [Math.max(...lngs) + padLng, Math.max(...lats) + padLat]]);
  }, [crop, plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle3d = () => {
    const map = mapRef.current;
    if (!map) return;
    const next = !tilted;
    setTilted(next);
    map.easeTo({ pitch: next ? 60 : 0, bearing: next ? map.getBearing() || -20 : 0, duration: 800 });
  };

  return (
    <div className="relative overflow-hidden rounded-2xl border" style={{ height, borderColor: 'rgba(51,65,85,0.6)' }}>
      <div ref={hostRef} className="h-full w-full" />

      {!crop && <div className="absolute left-2 top-2 flex gap-1 rounded-lg p-1 shadow-lg" style={{ background: 'rgba(15,32,64,0.88)' }}>
        {BASES.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBase(b.id)}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold"
            style={base === b.id ? { background: '#14b8a6', color: '#fff' } : { color: '#cbd5e1' }}
          >
            {b.icon}
            {b.label}
          </button>
        ))}
        <button
          type="button"
          onClick={toggle3d}
          aria-pressed={tilted}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold"
          style={tilted ? { background: '#3b82f6', color: '#fff' } : { color: '#cbd5e1' }}
          title="Tilt the map into 3D (3D buildings on Map view)"
        >
          <Box className="h-3.5 w-3.5" />
          3D
        </button>
      </div>}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm"
          style={{ background: '#0e1822', color: '#fca5a5' }}>
          {error}
        </div>
      )}
    </div>
  );
}

// ── Overlay layers ───────────────────────────────────────────────────────────

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function drawOverlay(map: maplibregl.Map, d: Drawn) {
  // Campus features as 3D extrusions (beneath the plan, route and markers).
  const campusData: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: (d.campus ?? []).map((f) => {
      const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
      return {
        type: 'Feature',
        properties: { color: f.id === d.selectedCampusId ? '#14b8a6' : k.color, height: Math.max(f.heightM, 0.2) },
        geometry: { type: 'Polygon', coordinates: [campusFootprint(f)] },
      };
    }),
  };
  upsertGeoJson(map, 'campus', campusData, () =>
    map.addLayer(
      {
        id: 'campus', type: 'fill-extrusion', source: 'campus',
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.9 },
      },
      map.getLayer('plan') ? 'plan' : map.getLayer('route') ? 'route' : undefined,
    ),
  );

  const plan = d.plan;

  // Floor plan image, pinned by its corners.
  const planSrc = map.getSource('plan') as ImageSource | undefined;
  if (plan) {
    const coordinates = planCorners(plan);
    if (!planSrc) {
      map.addSource('plan', { type: 'image', url: plan.url, coordinates });
      // Always beneath the route and markers, even when placed after them.
      map.addLayer(
        { id: 'plan', type: 'raster', source: 'plan', paint: { 'raster-fade-duration': 0 } },
        map.getLayer('route') ? 'route' : undefined,
      );
    } else if ((planSrc as ImageSource & { url?: string }).url !== plan.url) {
      planSrc.updateImage({ url: plan.url, coordinates });
    } else {
      planSrc.setCoordinates(coordinates);
    }
    map.setPaintProperty('plan', 'raster-opacity', d.planOpacity ?? 0.85);
  } else if (planSrc) {
    map.removeLayer('plan');
    map.removeSource('plan');
  }

  // Cropped: an opaque sheet over the whole world with the plan's square cut
  // out, so only the plan shows (beneath the plan, route and markers).
  const maskData: GeoJSON.FeatureCollection = plan && d.cropToPlan
    ? {
        type: 'FeatureCollection',
        features: [{
          type: 'Feature', properties: {},
          geometry: { type: 'Polygon', coordinates: [[[-179, -85], [179, -85], [179, 85], [-179, 85], [-179, -85]], [...planCorners(plan), planCorners(plan)[0]].reverse()] },
        }],
      }
    : EMPTY;
  upsertGeoJson(map, 'crop-mask', maskData, () =>
    map.addLayer(
      { id: 'crop-mask', type: 'fill', source: 'crop-mask', paint: { 'fill-color': CROP_COLOR, 'fill-opacity': 1 } },
      map.getLayer('plan') ? 'plan' : map.getLayer('route') ? 'route' : undefined,
    ),
  );
  if (d.cropToPlan) {
    // Street names / place labels of the base map would float above the sheet.
    for (const l of map.getStyle().layers ?? []) {
      if (l.type === 'symbol' && map.getLayoutProperty(l.id, 'visibility') !== 'none') map.setLayoutProperty(l.id, 'visibility', 'none');
    }
  }

  // Route line + markers, in plan fractions → lat/lng.
  const toLngLat = (pt: PlanPoint): [number, number] => {
    const ll = planToLatLng(plan!, pt.x, pt.y);
    return [ll.lng, ll.lat];
  };
  const routeData: GeoJSON.FeatureCollection =
    plan && (d.route?.length ?? 0) > 1
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d.route!.map(toLngLat) } }] }
      : EMPTY;
  const marks: Array<[PlanPoint | null | undefined, string]> = [
    [d.origin, MAP_THEME.markers.origin],
    [d.destination, MAP_THEME.markers.destination],
    [d.live, MAP_THEME.markers.live],
  ];
  const pointData: GeoJSON.FeatureCollection = plan
    ? {
        type: 'FeatureCollection',
        features: marks
          .filter((m): m is [PlanPoint, string] => Boolean(m[0]))
          .map(([pt, color]) => ({ type: 'Feature', properties: { color }, geometry: { type: 'Point', coordinates: toLngLat(pt) } })),
      }
    : EMPTY;

  upsertGeoJson(map, 'route', routeData, () =>
    map.addLayer({
      id: 'route', type: 'line', source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': MAP_THEME.route.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 16, 3, 20, 8] },
    }),
  );
  upsertGeoJson(map, 'points', pointData, () =>
    map.addLayer({
      id: 'points', type: 'circle', source: 'points',
      paint: {
        'circle-color': ['get', 'color'],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 5, 20, 10],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 3,
      },
    }),
  );
}

function upsertGeoJson(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection, addLayer: () => void) {
  const src = map.getSource(id) as GeoJSONSource | undefined;
  if (src) {
    src.setData(data);
  } else {
    map.addSource(id, { type: 'geojson', data });
    addLayer();
  }
}
