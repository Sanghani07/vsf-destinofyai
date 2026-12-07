import * as THREE from 'three';
import maplibregl, { type CustomLayerInterface } from 'maplibre-gl';
import type { CampusFeature } from '@destinofy/shared';
import { offsetLatLng, planCorners, planToLatLng, type PlanGeo } from '@/lib/geo';
import { buildCity, type BuiltCity, type CityWorld } from './cityScene';

// The realistic campus models (buildings with windows and water tanks, the
// temple, grounds, trees, the see-through hospital shell) drawn on the free
// MapLibre map — the same models the Google map shows — as a three.js
// custom layer, with name labels as map markers.

export const CITY_LAYER_ID = 'city3d';

export interface CityInput {
  world: CityWorld | null | undefined;
  anchor: { lat: number; lng: number };
  plan?: (PlanGeo & { outline?: Array<[number, number]> | null }) | null;
  campus?: CampusFeature[];
}

export class MapLibreCity {
  private city: BuiltCity | null = null;
  private key = '';
  private world: CityWorld | null = null;
  private markers: maplibregl.Marker[] = [];
  private renderer: THREE.WebGLRenderer | null = null;
  private camera = new THREE.Camera();
  private transform = new THREE.Matrix4();

  constructor(private map: maplibregl.Map) {}

  /** (Re)builds the models when the world, plan or campus changed, and (re)adds the layer after a style switch. */
  sync(d: CityInput, beforeId?: string) {
    const key = JSON.stringify([d.anchor, d.plan && [d.plan.lat, d.plan.lng, d.plan.widthM, d.plan.heightM, d.plan.headingDeg, d.plan.outline?.length ?? 0], (d.campus ?? []).map((f) => f.id)]);
    if (d.world !== this.world || key !== this.key) {
      this.clear();
      this.world = d.world ?? null;
      this.key = key;
      if (d.world) this.build(d.world, d);
    }
    if (this.city && !this.map.getLayer(CITY_LAYER_ID)) this.map.addLayer(this.layer(), beforeId);
    if (!this.city && this.map.getLayer(CITY_LAYER_ID)) this.map.removeLayer(CITY_LAYER_ID);
  }

  destroy() {
    this.clear();
    this.renderer = null;
  }

  private build(world: CityWorld, d: CityInput) {
    const planRect = d.plan ? planCorners(d.plan).map(([lng, lat]) => ({ lat, lng })) : undefined;
    const hospitalOutline = d.plan?.outline?.map(([x, y]) => planToLatLng(d.plan!, x, y));
    const city = buildCity(world, { anchor: d.anchor, overlay: true, planRect, hospitalOutline, campus: d.campus, names: true });
    this.city = city;

    // Scene metres (x east, y up, z south) → MapLibre mercator units (x east, y south, z up).
    const mc = maplibregl.MercatorCoordinate.fromLngLat([d.anchor.lng, d.anchor.lat], 0);
    const s = mc.meterInMercatorCoordinateUnits();
    this.transform = new THREE.Matrix4()
      .makeTranslation(mc.x, mc.y, mc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

    this.markers = city.labels.map((l) => {
      const ll = offsetLatLng(d.anchor.lat, d.anchor.lng, l.position.x, -l.position.z);
      return new maplibregl.Marker({ element: labelEl(l.text, l.tone), anchor: 'bottom' })
        .setLngLat([ll.lng, ll.lat])
        .addTo(this.map);
    });
  }

  private clear() {
    this.markers.forEach((m) => m.remove());
    this.markers = [];
    if (this.map.getLayer(CITY_LAYER_ID)) this.map.removeLayer(CITY_LAYER_ID);
    this.city?.dispose();
    this.city = null;
  }

  private layer(): CustomLayerInterface {
    return {
      id: CITY_LAYER_ID,
      type: 'custom',
      renderingMode: '3d',
      onAdd: (map, gl) => {
        this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
        this.renderer.autoClear = false;
      },
      onRemove: () => {
        this.renderer = null;
      },
      render: (_gl, matrix) => {
        if (!this.renderer || !this.city) return;
        this.camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix as unknown as number[]).multiply(this.transform);
        this.renderer.resetState();
        this.renderer.render(this.city.scene, this.camera);
      },
    };
  }
}

function labelEl(text: string, tone: string) {
  const accent = tone === 'hospital' ? '#e11d48' : tone === 'temple' ? '#f59e0b' : null;
  const el = document.createElement('div');
  el.textContent = text;
  Object.assign(el.style, {
    padding: accent ? '4px 10px' : '2px 7px',
    borderRadius: '999px',
    font: `${accent ? 700 : 600} ${accent ? 13 : 11}px system-ui, sans-serif`,
    whiteSpace: 'nowrap',
    background: accent ?? 'rgba(255,255,255,0.92)',
    color: accent ? '#fff' : '#1f2937',
    boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
    border: accent ? '2px solid #fff' : '1px solid rgba(0,0,0,0.1)',
    pointerEvents: 'none',
  });
  return el;
}
