import type { CampusFeatureKind } from '@destinofy/shared';
// Named import on purpose: Vite tree-shakes JSON by top-level key, so only
// "theme" reaches the browser bundle — never the hospital "data" section.
import { theme } from '../../../destinofy.map.json';

// Map look & feel, edited in destinofy.map.json → "theme" at the project root.

export interface CampusKindStyle {
  label: string;
  emoji: string;
  /** Wall / slab colour. */
  color: string;
  /** Roof accent (temple shikhara, hospital roof…). */
  roof: string;
  widthM: number;
  depthM: number;
  heightM: number;
  /** Drawn as a flat ground area rather than a block. */
  flat?: boolean;
}

export interface MapTheme {
  /** Which extra patient views are on. All false = the original Google map + 3D Indoor. */
  patientViews: {
    city: boolean;
    satellite3d: boolean;
    campusOnMap: boolean;
    /** Realistic 3D buildings, temple, grounds and a hospital shell around the floor plan on the Google map. */
    models3d: boolean;
  };
  googleMap: {
    mapType: 'roadmap' | 'satellite' | 'hybrid' | 'terrain';
    zoom: number;
    zoomWithPlan: number;
    patientTilt: number;
    editorTilt: number;
    tiltButton3d: number;
    streetView: boolean;
    /** Vector map (tilt/rotate, 3D buildings). false = Google's standard flat map. */
    vector: boolean;
  };
  /** Photorealistic 3D "3D Live" view. */
  live3d: {
    mode: 'HYBRID' | 'SATELLITE';
    /** Ground height above sea level at the hospital — the 3D camera measures
     *  altitude from sea level, so it aims here (Open-Meteo / any elevation map). */
    groundAltitudeM: number;
    /** Camera distance from the target, metres. */
    range: number;
    tilt: number;
    heading: number;
    /** One 360° fly-around takes this long. */
    tourSeconds: number;
    /** Start the 360° tour when the view opens. */
    autoTour: boolean;
    hospitalOutline: string;
    hospitalFill: string;
    /** Hex alpha appended to campus colours for the glowing volumes (00–ff). */
    campusFillAlpha: string;
  };
  /** Game-style "3D City" view. */
  city: {
    autoRotateSpeed: number;
    cameraDistance: number;
    cameraHeight: number;
    /** Brightness (tone-mapping exposure). */
    exposure: number;
    /** Plain place names show within this camera distance (m); key labels always show. */
    labelDistance: number;
  };
  freeMap: { base: 'streets' | 'satellite' | 'hybrid'; zoom: number };
  /** paperless: the plan's white paper is see-through on the outdoor map; the
   *  building gets a solid floor (floorFill/floorOpacity) and an outline. */
  floorPlan: { opacity: number; paperless?: boolean; floorFill?: string; floorOpacity?: number; outlineColor?: string };
  route: { color: string; halo: string; width: number };
  markers: { origin: string; destination: string; live: string };
  campusKinds: Record<CampusFeatureKind, CampusKindStyle>;
  /** Buildings get a colour from this list (stable per building) so the campus reads colourful. */
  buildingPalette: string[];
  /** Patient "3D Indoor" floor map (floor-plan image mode). Patients switch with the sun/moon button. */
  indoor: {
    defaultMode: IndoorMode;
    dark: IndoorPalette;
    light: IndoorPalette;
  };
}

export type IndoorMode = 'dark' | 'light';

export interface IndoorPalette {
  name: string;
  /** Around the building. */
  bg: string;
  grid: string;
  /** Soft light pool under the building. */
  glow: string;
  /** Floor slab gradient (top → bottom) and its edge line. */
  slabTop: string;
  slabBottom: string;
  slabEdge: string;
  /** Floor-plan line colour, and an optional glow behind the lines ("" = none). */
  walls: string;
  wallGlow: string;
  /** Route gradient (start → destination) and its soft halo. */
  routeFrom: string;
  routeTo: string;
  routeHalo: string;
  you: string;
  dest: string;
  /** Room / turn name chips. */
  chipBg: string;
  chipBorder: string;
  chipText: string;
  turnText: string;
  /** Buttons, floor badge and legend. */
  panelBg: string;
  panelBorder: string;
  panelText: string;
  panelActive: string;
}

export const MAP_THEME = theme as MapTheme;
