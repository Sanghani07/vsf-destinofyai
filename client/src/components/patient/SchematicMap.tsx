import { useMemo, useEffect, useState, useRef, useCallback } from 'react';
import type { Direction, RouteFloor, RouteStep, RouteWaypoint } from '@destinofy/shared';
import type { GraphEdge, GraphLocation, VectorLayerName, VectorMap, VectorRoom } from '@/lib/api/publicNav';
import { Box, Layers, Maximize2, Minus, Moon, Plus, RotateCcw, Sun, X } from 'lucide-react';
import { MAP_THEME, type IndoorMode } from '@/lib/mapTheme';
import { WalkingPerson, type PersonTone } from './WalkingPerson';

/** Live position marker data. x/y are fractions of the plan image (y down). */
export interface LiveMarker {
  x: number;
  y: number;
  floor: number;
  /** Steps detected in the last ~1.5 s — animates the walking figure. */
  walking?: boolean;
  /** Facing direction as a vector in plan fractions (dx right, dy down). */
  facing?: { dx: number; dy: number } | null;
  tone?: PersonTone;
  /** Accuracy radius as a fraction of the plan width. */
  accuracyFrac?: number | null;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Glides the marker to each new position (~0.3 s) instead of jumping a
// stride at a time. Large jumps (QR re-anchor, floor change) snap instantly.
function useGlide(target: { x: number; y: number } | null | undefined, ms = 300) {
  const [pos, setPos] = useState(target ?? null);
  const posRef = useRef(pos);
  posRef.current = pos;
  useEffect(() => {
    if (!target) { setPos(null); return; }
    const from = posRef.current;
    if (!from || prefersReducedMotion() || Math.hypot(target.x - from.x, target.y - from.y) > 0.15) {
      setPos({ x: target.x, y: target.y });
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const e = 1 - (1 - t) * (1 - t); // ease-out
      setPos({ x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e });
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.x, target?.y]);
  return pos;
}

interface Props {
  floor: RouteFloor;
  waypoints: RouteWaypoint[];
  floors?: RouteFloor[];          // all route floors, used for floor-transition labels
  showOrigin?: boolean;
  destinationLocationId?: string;
  animate?: boolean;
  steps?: RouteStep[];
  graphLocations?: GraphLocation[];
  graphEdges?: GraphEdge[];
  onExpand?: () => void;
  /** When true: fills parent height, drops rounded corners/border — for fullscreen overlay */
  fullscreen?: boolean;
  /** Index of the last completed step — trims the route line up to that node */
  completedStepIndex?: number;
  livePosition?: LiveMarker | null;
  /**
   * Wrong-way trail (plan fractions): [route point where the patient left the
   * route, …their steps since]. Drawn red; the blue route continues from its
   * first point so the way back is visible.
   */
  offRouteTrail?: Array<{ x: number; y: number }> | null;
  /** Clean vector floor map (rooms from the CAD drawing). When set, the map
   *  switches to the light Google-style look and draws rooms instead of the
   *  plan image. */
  vectorMap?: VectorMap | null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

// Cloudinary serves PDFs as-is; inject f_png,pg_1 transformation so the
// first page is rendered as a PNG image — same approach as the graph editor.
function toDisplayUrl(url: string | undefined): string | undefined {
  if (!url) return url;
  if (url.toLowerCase().endsWith('.pdf') && url.includes('/upload/')) {
    return url.replace('/upload/', '/upload/f_png,pg_1/');
  }
  return url;
}

function dirLabel(d?: Direction, type?: RouteStep['type']): string {
  if (type === 'lift') return 'Take Lift';
  if (type === 'stairs') return 'Use Stairs';
  switch (d) {
    case 'left': return 'Turn Left'; case 'right': return 'Turn Right';
    case 'slight-left': return 'Slight Left'; case 'slight-right': return 'Slight Right';
    case 'u-turn': return 'U-Turn'; default: return '';
  }
}
function isMeaningful(s: RouteStep) {
  return s.type === 'lift' || s.type === 'stairs' ||
    s.direction === 'left' || s.direction === 'right' ||
    s.direction === 'slight-left' || s.direction === 'slight-right' || s.direction === 'u-turn';
}

// SVG path for a closed polygon given in plan fractions.
function polyPath(poly: Array<[number, number]>, toSvg: (x: number, y: number) => [number, number]): string {
  return poly.map(([x, y], i) => {
    const [sx, sy] = toSvg(x, y);
    return `${i ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
  }).join(' ') + ' Z';
}

// Straight polyline path — no bezier smoothing; hospital corridors are rectilinear
function straightPath(pts: [number, number][]): string {
  if (pts.length < 2) return '';
  return 'M ' + pts.map(([x, y]) => `${x},${y}`).join(' L ');
}

// ── Palette — Google Maps dark-mode inspired ──────────────────────────────────

// Grey network (corridors shown when no floor plan image)
const NET = {
  walkStroke:   '#1e3a5a',
  liftStroke:   '#5a4010',
  surface:      '#111e2d',
  junctionFill: '#182a40',
  nodeFill:     '#1e3550',
  labelText:    '#4a6a8a',
  labelBg:      'rgba(8,18,32,0.88)',
} as const;

// Route colours — vivid so they pop off the dark map
const R = {
  casing:     '#1a56c4',
  fill:       '#4285f4',   // Google Maps signature blue
  chevron:    '#ffffff',   // white chevrons for maximum contrast
  liftBadge:  '#f59e0b',
  turnBadge:  '#93c5fd',
  badgeBg:    '#0a1020',
  badgeBorder:'#2563eb',
} as const;


// ── Light "Google indoor map" palette (vector floor maps) ────────────────────
const LIGHT = {
  bg:        '#e8eaed',  // outside the building
  building:  '#f8f9fa',
  buildingStroke: '#bdc1c6',
  roomStroke: '#c8ccd1',
  label:     '#3c4043',
  labelHalo: '#ffffff',
} as const;

// Detailed drawing (v2): architectural-sheet look — white floor, crisp lines.
const SHEET = {
  bg: '#f1f3f4',        // Google Maps light background
  floor: '#ffffff',
  outline: '#dadce0',
  name: '#3c4043',
  dim: '#80868b',
  halo: '#ffffff',
  blue: '#4285f4',      // Google blue — route, you
  blueDark: '#1967d2',
  red: '#ea4335',
} as const;
/** Small emoji for a room name chip — makes rooms recognisable at a glance. */
function roomEmoji(name: string): string {
  const n = name.toUpperCase();
  if (/TOILET|\bWC\b|GENTS|LADIES|WASH/.test(n)) return '🚻';
  if (/LIFT|ELEVATOR/.test(n)) return '🛗';
  if (/STAIR|RAMP/.test(n)) return '🪜';
  if (/WARD|ICU|HDU/.test(n)) return '🛏️';
  if (/LAB|CATH|X-?RAY|SCAN|RADIO/.test(n)) return '🔬';
  if (/NURSE/.test(n)) return '👩‍⚕️';
  if (/DOCTOR|H\.?O\.?U/.test(n)) return '👨‍⚕️';
  if (/KIDNEY|KTU|DIALYSIS|EXAMIN|TREATMENT|CLINIC|OPD|EMERGENCY/.test(n)) return '🩺';
  if (/PANTRY|PENTRY|CAFE|CANTEEN/.test(n)) return '☕';
  if (/DRINKING|WATER/.test(n)) return '🚰';
  if (/STORE/.test(n)) return '📦';
  if (/LIBRAR|SEMINAR|CONFERENCE|CLASS|MUSEUM|RESEARCH|LIBRAR/.test(n)) return '📚';
  if (/OFFICE|CABIN|ACCOUNT|DEPT|DEPARTMENT|HOD|STAFF|FACULTY/.test(n)) return '💼';
  return '';
}

/** Names shown within this many metres of the route (or of you, before a search). */
const LABEL_BUFFER_M = 8;
/** Width of the bright band kept around the route; the rest of the floor fades. */
const FOCUS_BUFFER_M = 12;
// Draw order (bottom → top) and style per drawing layer. Widths are screen px.
const SHEET_LAYERS: Array<{ key: VectorLayerName; color: string; width: (z: number) => number; minZoom?: number }> = [
  { key: 'furniture', color: '#dadce0', width: () => 0.6, minZoom: 1.6 },
  { key: 'stairs',    color: '#9aa0a6', width: () => 0.8 },
  { key: 'columns',   color: '#80868b', width: () => 0.8 },
  { key: 'windows',   color: '#8ab4f8', width: (z) => Math.min(1.3, 0.7 + z * 0.1) },
  { key: 'doors',     color: '#f9ab00', width: (z) => Math.min(1.3, 0.7 + z * 0.1) },
  { key: 'walls',     color: '#5f6368', width: (z) => Math.min(2.2, 0.9 + z * 0.28) },
];

// Google-style room colours by what the room is.
function roomFill(r: VectorRoom): string {
  const n = r.name.toUpperCase();
  switch (r.kind) {
    case 'corridor': return '#ffffff';
    case 'restroom': return '#e3edfd';
    case 'lift':
    case 'stairs':   return '#fdf1c7';
    case 'service':
    case 'space':    return '#e6e8eb';
  }
  if (/WARD/.test(n)) return '#e3f3e6';
  if (/ICU|OT\b|THEAT|LAB|CATH|DIALYSIS|KTU|KIDNEY|TREATMENT|EXAMIN|EMERGENCY|X-?RAY|SCAN/.test(n)) return '#fce4e1';
  if (/OFFICE|CABIN|STORE|PANTRY|PENTRY|REST|DUTY|NURSE|DOCTOR|SEMINAR|LIBRARY|DEMO/.test(n)) return '#ede7f6';
  return '#eef0f3';
}
// Patients see the floor in 3D perspective by default; the cube button flattens it.
const TILT_3D = 35;

// ── Indoor theme (floor-plan image mode) — destinofy.map.json → theme.indoor ──
const INDOOR = MAP_THEME.indoor;
const MODE_KEY = 'destinofy.indoorMode';

// The patient's dark / light choice, remembered on this device.
function useIndoorMode(): [IndoorMode, () => void] {
  const [mode, setMode] = useState<IndoorMode>(() => {
    try {
      const saved = localStorage.getItem(MODE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch { /* storage blocked */ }
    return INDOOR.defaultMode;
  });
  const toggle = useCallback(() => setMode((m) => {
    const next: IndoorMode = m === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(MODE_KEY, next); } catch { /* storage blocked */ }
    return next;
  }), []);
  return [mode, toggle];
}

/** '#a5c4e8' → '0.647 0.769 0.910' for an feColorMatrix row. */
function rgbUnit(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function turnGlyph(d?: Direction): string {
  switch (d) {
    case 'left': return '↰'; case 'right': return '↱';
    case 'slight-left': return '↖'; case 'slight-right': return '↗';
    case 'u-turn': return '↶'; default: return '';
  }
}

export function SchematicMap({
  floor, waypoints, floors = [], showOrigin, destinationLocationId,
  animate = true, steps = [], graphLocations = [], graphEdges = [], onExpand, fullscreen = false,
  completedStepIndex = 0, livePosition, offRouteTrail, vectorMap,
}: Props) {
  const [drawn, setDrawn]             = useState(false);
  const [zoom, setZoom]               = useState(1.2);
  const [pan, setPan]                 = useState({ x: 0, y: 0 });
  const [rotation, setRotation]       = useState(0); // degrees; mutated live via rotRef during gesture
  const glided = useGlide(livePosition);
  const [mode, toggleMode]            = useIndoorMode();
  const P    = INDOOR[mode];
  const YOU  = P.you;
  const DEST = P.dest;
  const [tilt, setTilt]               = useState(TILT_3D); // 0 = flat, TILT_3D = perspective (default)
  const [autoFullscreen, setAutoFs]   = useState(false); // true while/after two-finger gesture on mobile
  const [svgAspect, setSvgAspect]     = useState(1);    // clientHeight/clientWidth; used in viewBox
  const [svgWidthPx, setSvgWidthPx]   = useState(600);  // on-screen width, for fixed-pixel labels
  const [isDesktop, setIsDesktop]     = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 640
  );
  const svgRef      = useRef<SVGSVGElement>(null);
  // Ref for the content <g> that carries the internal rotation transform.
  const mapGRef     = useRef<SVGGElement>(null);
  const dragRef     = useRef({ active: false, lastX: 0, lastY: 0 });
  // Refs let native touch handlers read AND write state without going through React,
  // giving frame-perfect 60 fps gesture updates with zero re-renders mid-gesture.
  const vbXRef      = useRef(0);
  const vbYRef      = useRef(0);
  const vbWRef      = useRef(0);
  const vbHRef      = useRef(0);
  const zoomRef     = useRef(1.2);
  const panRef      = useRef({ x: 0, y: 0 });
  const rotRef         = useRef(0);
  // autoFsRef mirrors autoFullscreen so the touch handler can read it without
  // being inside React's render cycle.
  const autoFsRef    = useRef(false);
  const isDesktopRef = useRef(isDesktop);
  // Tracks the SVG element's pixel height/width ratio so the viewBox can be
  // expanded to fill the screen exactly when in fullscreen (no letterboxing).
  const svgAspectRef = useRef(1); // clientHeight / clientWidth

  const segment = useMemo(() => {
    if (!waypoints.length) return [];
    const filtered = waypoints.filter((w) => {
      if (!w.floorId || !floor.id) return true;
      return (
        w.floorId === floor.id ||
        String(w.floorId) === String(floor.id) ||
        String(w.floorId) === String(floor.order) ||
        String(w.floorId).includes(String(floor.order)) ||
        String(floor.id).includes(String(w.floorId))
      );
    });
    return filtered.length > 0 ? filtered : waypoints; // Fallback to all waypoints so route line NEVER vanishes!
  }, [waypoints, floor.id, floor.order]);

  // Slice the route forward from the last completed step's end-node so the
  // blue line shortens as the user ticks off steps. Camera/bounding-box still
  // uses the full `segment` so the map doesn't jump around.
  const activeSegment = useMemo(() => {
    if (completedStepIndex <= 0 || !steps.length) return segment;
    const doneStep = steps[completedStepIndex];
    if (!doneStep?.toLocationId) return segment;
    const idx = segment.findIndex((w) => w.locationId === doneStep.toLocationId);
    if (idx > 0 && idx < segment.length - 1) {
      return segment.slice(idx);
    } else if (idx >= segment.length - 1 && segment.length >= 2) {
      return segment.slice(segment.length - 2); // Retain final 2 nodes upon arrival so route never disappears
    }
    return segment;
  }, [segment, completedStepIndex, steps]);

  useEffect(() => {
    if (!animate) { setDrawn(true); return; }
    setDrawn(false);
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, [floor.id, animate]);

  // Map units: x in [0, 100], y in [0, SY]. SY keeps the plan's real
  // proportions (it used to be stretched into a square).
  const SY = 100 * (vectorMap?.aspect
    ?? (floor.widthMeters && floor.heightMeters ? floor.heightMeters / floor.widthMeters : 1));
  const light = !!vectorMap;
  // v2 = the drawing itself (walls, doors, windows, text as drawn).
  const sheet = vectorMap?.version === 2 && vectorMap.layers ? vectorMap : null;
  const toSvg = useCallback((x: number, y: number): [number,number] => [x*100, y*SY], [SY]);

  // Bounding box from graph (full floor) when available, else route pts
  const { vbX, vbY, vbW, vbH } = useMemo(() => {
    const PAD = 14; const MIN = 64;
    const q = vectorMap?.version === 2 ? 10000 : 1;
    const outlinePts = vectorMap?.outline.flat().map(([x, y]) => ({ x: x / q, y: y / q })) ?? [];
    const src = outlinePts.length > 0 ? outlinePts
      : graphLocations.length > 0 ? graphLocations : segment.map(w => ({ x: w.x, y: w.y }));
    if (src.length === 0) return { vbX:0, vbY:0, vbW:100, vbH:SY };
    const xs = src.map(w => w.x*100), ys = src.map(w => w.y*SY);
    let x0 = Math.min(...xs)-PAD, x1 = Math.max(...xs)+PAD;
    let y0 = Math.min(...ys)-PAD, y1 = Math.max(...ys)+PAD;
    if (x1-x0 < MIN) { const d=(MIN-(x1-x0))/2; x0-=d; x1+=d; }
    if (y1-y0 < MIN) { const d=(MIN-(y1-y0))/2; y0-=d; y1+=d; }
    x0=Math.max(-15,x0); y0=Math.max(-15,y0); x1=Math.min(115,x1); y1=Math.min(SY+15,y1);
    return { vbX:x0, vbY:y0, vbW:x1-x0, vbH:y1-y0 };
  }, [graphLocations, segment, vectorMap, SY]);

  // Auto-fit: zoom + pan so the route segment fills the visible area
  const fittedCamera = useMemo(() => {
    if (segment.length < 2) return { zoom: 1.2, pan: { x: 0, y: 0 } };
    const PAD = 10; // SVG-unit padding around route bbox
    const xs = segment.map(w => w.x * 100);
    const ys = segment.map(w => w.y * SY);
    const minX = Math.min(...xs) - PAD, maxX = Math.max(...xs) + PAD;
    const minY = Math.min(...ys) - PAD, maxY = Math.max(...ys) + PAD;
    const routeW = Math.max(maxX - minX, 1);
    const routeH = Math.max(maxY - minY, 1);
    const z = Math.min(6, Math.max(0.8, Math.min(vbW / routeW, vbH / routeH) * 1.2));
    return {
      zoom: z,
      pan: {
        x: (minX + maxX) / 2 - (vbX + vbW / 2),
        y: (minY + maxY) / 2 - (vbY + vbH / 2),
      },
    };
  }, [segment, vbX, vbY, vbW, vbH, SY]);

  // Apply auto-fit once per floor + graph load (keyed so user pan/zoom is not overridden)
  const fittedRef = useRef('');
  useEffect(() => {
    const key = `${floor.id}:${Math.round(vbW)}`;
    if (fittedRef.current === key) return;
    fittedRef.current = key;
    setZoom(fittedCamera.zoom);
    setPan(fittedCamera.pan);
  }, [floor.id, vbW, fittedCamera]);

  // Route-heading alignment: rotate map once on load so the first navigation step
  // points upward on screen, making it immediately clear which direction to walk.
  // Uses the same per-floor key as fittedRef so it fires exactly once per route load.
  const routeAlignedRef = useRef('');
  useEffect(() => {
    if (activeSegment.length < 2) return;
    const key = `${floor.id}:${Math.round(vbW)}:${completedStepIndex}`;
    if (routeAlignedRef.current === key) return;
    routeAlignedRef.current = key;
    const w0 = activeSegment[0]!, w1 = activeSegment[1]!;
    const dx = (w1.x - w0.x) * 100;
    const dy = (w1.y - w0.y) * SY;
    const theta = Math.atan2(dy, dx) * (180 / Math.PI);
    const rot = ((270 - theta) % 360 + 360) % 360;
    rotRef.current = rot;
    setRotation(rot);
  }, [floor.id, vbW, activeSegment, completedStepIndex]);

  const locById = useMemo(() => {
    const m: Record<string, GraphLocation> = {};
    for (const l of graphLocations) m[l.id] = l;
    return m;
  }, [graphLocations]);

  // viewCx/viewCy are the SVG-coordinate centre of the current viewport.
  // They serve as the rotation pivot for the inner content <g> transform so the
  // map always rotates around the screen centre — identical to Google Maps.
  const { viewBox, viewCx, viewCy } = useMemo(() => {
    const w = vbW / zoom;
    // In fullscreen mode expand the viewBox height to match the SVG element's
    // actual aspect ratio (measured by ResizeObserver → svgAspect state) so the
    // portrait screen is filled edge-to-edge with no letterboxing.
    const h = autoFullscreen ? w * svgAspect : vbH / zoom;
    const cx0 = vbX + vbW/2 + pan.x, cy0 = vbY + vbH/2 + pan.y;
    const cx = w >= vbW ? vbX + vbW/2 : Math.max(vbX + w/2, Math.min(vbX + vbW - w/2, cx0));
    const cy = h >= vbH ? vbY + vbH/2 : Math.max(vbY + h/2, Math.min(vbY + vbH - h/2, cy0));
    return { viewBox: `${cx-w/2} ${cy-h/2} ${w} ${h}`, viewCx: cx, viewCy: cy };
  }, [vbX, vbY, vbW, vbH, zoom, pan, autoFullscreen, svgAspect]);

  // Map units per screen pixel — for fixed-pixel labels and the blue dot.
  const unitsPerPx = (vbW / zoom) / Math.max(200, svgWidthPx);

  // Base stroke in SVG-coordinate units (constant screen-pixel size).
  const sw = (vbW / zoom) * 0.022;
  // Route line grows gently with zoom (zoom^0.3) — thinner when zoomed out,
  // slightly thicker when zoomed in, matching Google Maps feel.
  const routeSw = sw * Math.pow(zoom, 0.3);

  // Text scale — larger on mobile/touch for finger readability; slightly smaller on
  // desktop where a pointer is precise.  All values remain sw-based so they stay
  // constant on-screen regardless of zoom level, matching turn-direction labels.
  const labelLg = sw * (isDesktop ? 0.92 : 1.15);   // turn directions · You chip · dest pill
  const labelMd = sw * (isDesktop ? 0.88 : 1.10);   // waypoint room pills
  const labelSm = sw * (isDesktop ? 0.94 : 1.05);   // nearby room names

  const resetCamera = useCallback(() => {
    setZoom(fittedCamera.zoom);
    setPan(fittedCamera.pan);
    setRotation(0);
    setTilt(TILT_3D);
    rotRef.current = 0;
    autoFsRef.current = false;
    setAutoFs(false);
    if (mapGRef.current) mapGRef.current.setAttribute('transform', '');
  }, [fittedCamera]);

  const zoomIn    = () => setZoom(z => Math.min(6, z*1.4));
  const zoomOut   = () => setZoom(z => Math.max(0.3, z/1.4));
  const toggleTilt = useCallback(() => setTilt(t => t === 0 ? TILT_3D : 0), []);

  // Track desktop/mobile breakpoint
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep refs in sync with React state so touch handlers always read current values.
  // panRef / zoomRef are also written by touch handlers during gestures.
  useEffect(() => { vbXRef.current       = vbX;       }, [vbX]);
  useEffect(() => { vbYRef.current       = vbY;       }, [vbY]);
  useEffect(() => { vbWRef.current       = vbW;       }, [vbW]);
  useEffect(() => { vbHRef.current       = vbH;       }, [vbH]);
  useEffect(() => { zoomRef.current      = zoom;      }, [zoom]);
  useEffect(() => { panRef.current       = pan;       }, [pan]);
  useEffect(() => { rotRef.current       = rotation;  }, [rotation]);

  // ── Follow-me camera ────────────────────────────────────────────────────
  // Keep the walking figure in view: when it drifts out of the middle of the
  // screen, re-centre on it — unless the user panned/zoomed in the last 6 s.
  const userGestureAtRef = useRef(0);
  useEffect(() => {
    if (!glided || !livePosition) return;
    if (Date.now() - userGestureAtRef.current < 6000) return;
    const lx = glided.x * 100;
    const ly = glided.y * SY;
    const w = vbW / zoom;
    const h = autoFullscreen ? w * svgAspect : vbH / zoom;
    // Offset from the view centre, turned into screen orientation (content is rotated about the centre).
    const r = (rotation * Math.PI) / 180;
    const dx = lx - viewCx;
    const dy = ly - viewCy;
    const sx = dx * Math.cos(r) - dy * Math.sin(r);
    const sy = dx * Math.sin(r) + dy * Math.cos(r);
    if (Math.abs(sx) < w * 0.32 && Math.abs(sy) < h * 0.32) return;
    setPan({ x: lx - (vbX + vbW / 2), y: ly - (vbY + vbH / 2) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glided?.x, glided?.y, floor.id, vbW]);
  useEffect(() => { isDesktopRef.current = isDesktop; }, [isDesktop]);

  // ResizeObserver keeps svgAspectRef (h/w) in sync with the SVG element's actual
  // pixel size. During autoFullscreen the element expands to fill the viewport;
  // liveViewBox (inside the native touch handler) reads this ref so it can expand
  // the SVG viewBox to fill that space with no letterboxing.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth  || 1;
      const h = el.clientHeight || 1;
      const ratio = h / w;
      svgAspectRef.current = ratio;
      setSvgAspect(ratio); // triggers React re-render so viewBox useMemo picks up new ratio
      setSvgWidthPx(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Native touch listeners (attached once).
  // KEY PERF TRICK: during a gesture we bypass React state entirely — we mutate
  // refs and call el.setAttribute('viewBox', …) directly at native frame rate
  // (no re-renders, no VDOM diffing).  React is notified only ONCE when all
  // fingers lift, triggering a single commit re-render.  This matches how
  // Google Maps achieves 60 fps pinch/pan on mobile.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    let lastDist = 0;
    let lastAngle = 0;
    let lastTX = 0, lastTY = 0;
    let panning = false;

    // Angle (degrees) between two touch points — used for rotation delta each frame.
    const touchAngle = (a: Touch, b: Touch) =>
      Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * (180 / Math.PI);

    // Build the viewBox string purely from refs — no React state read.
    const liveViewBox = () => {
      const z = zoomRef.current, p = panRef.current;
      const W = vbWRef.current, H = vbHRef.current;
      const X = vbXRef.current, Y = vbYRef.current;
      const w = W / z;
      const h = autoFsRef.current ? w * svgAspectRef.current : H / z;
      const cx0 = X + W / 2 + p.x, cy0 = Y + H / 2 + p.y;
      const cx = w >= W ? X + W/2 : Math.max(X + w/2, Math.min(X + W - w/2, cx0));
      const cy = h >= H ? Y + H/2 : Math.max(Y + h/2, Math.min(Y + H - h/2, cy0));
      return { vb: `${cx - w / 2} ${cy - h / 2} ${w} ${h}`, cx, cy };
    };

    // Rotation transform for the inner content <g> — rotates around the screen
    // centre (cx,cy in SVG coords) so the map pivots around the middle of the screen.
    const applyGroupTransform = (cx: number, cy: number) => {
      mapGRef.current?.setAttribute('transform', `rotate(${rotRef.current}, ${cx}, ${cy})`);
    };

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 2) {
        panning = false;
        const a = e.touches[0]!, b = e.touches[1]!;
        lastDist  = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        lastAngle = touchAngle(a, b);
        if (!autoFsRef.current && !isDesktopRef.current) {
          autoFsRef.current = true;
          setAutoFs(true);
        }
      } else if (e.touches.length === 1) {
        panning = true;
        lastTX = e.touches[0]!.clientX;
        lastTY = e.touches[0]!.clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (e.touches.length === 2) {
        panning = false;
        const a = e.touches[0]!, b = e.touches[1]!;
        const dist  = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const angle = touchAngle(a, b);

        if (lastDist > 0) {
          zoomRef.current = Math.min(6, Math.max(0.3, zoomRef.current * dist / lastDist));

          let dAngle = angle - lastAngle;
          if (dAngle >  180) dAngle -= 360;
          if (dAngle < -180) dAngle += 360;
          rotRef.current += dAngle;

          // SVG-internal rotation: rotate the content <g>, not the SVG element.
          const { vb, cx, cy } = liveViewBox();
          el.setAttribute('viewBox', vb);
          applyGroupTransform(cx, cy);
        }
        lastDist  = dist;
        lastAngle = angle;
      } else if (e.touches.length === 1 && panning) {
        const t = e.touches[0]!;
        const dx = t.clientX - lastTX;
        const dy = t.clientY - lastTY;
        lastTX = t.clientX;
        lastTY = t.clientY;

        // Un-rotate pan delta so dragging feels natural at any map rotation.
        const angle = -(rotRef.current * Math.PI) / 180;
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const rdx = dx * cos - dy * sin;
        const rdy = dx * sin + dy * cos;
        const z = zoomRef.current;
        const w = el.clientWidth  || 1;
        const h = el.clientHeight || 1;
        panRef.current = {
          x: panRef.current.x - rdx * ((vbWRef.current / z) / w),
          y: panRef.current.y - rdy * ((vbHRef.current / z) / h),
        };
        // Update both viewBox AND group transform (pan moves the rotation pivot).
        const { vb, cx, cy } = liveViewBox();
        el.setAttribute('viewBox', vb);
        applyGroupTransform(cx, cy);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) lastDist = 0;
      if (e.touches.length === 1) {
        panning = true;
        lastTX = e.touches[0]!.clientX;
        lastTY = e.touches[0]!.clientY;
      } else if (e.touches.length === 0) {
        panning = false;
        userGestureAtRef.current = Date.now();
        setZoom(zoomRef.current);
        setPan({ ...panRef.current });
        setRotation(rotRef.current);
      }
    };

    el.addEventListener('touchstart',  onTouchStart,  { passive: false });
    el.addEventListener('touchmove',   onTouchMove,   { passive: false });
    el.addEventListener('touchend',    onTouchEnd,    { passive: false });
    el.addEventListener('touchcancel', onTouchEnd,    { passive: false });
    return () => {
      el.removeEventListener('touchstart',  onTouchStart);
      el.removeEventListener('touchmove',   onTouchMove);
      el.removeEventListener('touchend',    onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Mouse-only handlers for desktop pan (touch is handled above)
  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    userGestureAtRef.current = Date.now();
    setZoom(z => Math.min(6, Math.max(0.3, z*(e.deltaY<0 ? 1.15 : 1/1.15))));
  }, []);
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    userGestureAtRef.current = Date.now();
    (e.target as Element).setPointerCapture(e.pointerId);
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
  }, []);
  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || !dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current = { ...dragRef.current, lastX: e.clientX, lastY: e.clientY };
    const el = svgRef.current;
    if (!el) return;
    // Un-rotate pan delta so mouse drag feels natural when the map is rotated.
    const angle = -(rotRef.current * Math.PI) / 180;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const rdx = dx * cos - dy * sin;
    const rdy = dx * sin + dy * cos;
    const w = el.clientWidth  || 1;
    const h = el.clientHeight || 1;
    setPan(p => ({ x: p.x - rdx * (vbW / zoom / w), y: p.y - rdy * (vbH / zoom / h) }));
  }, [vbW, vbH, zoom]);
  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    dragRef.current.active = false;
  }, []);

  // Route pts in SVG space — derived from active segment, connecting dynamically to livePosition ("You")
  const routePts = useMemo<[number,number][]>(() => {
    const basePts = activeSegment.map(w => toSvg(w.x, w.y));
    if (!livePosition || (livePosition.floor !== undefined && livePosition.floor !== floor.order && floor.order !== undefined)) {
      return basePts;
    }
    // Off route: the blue line continues from where they left it, not from them.
    const from = offRouteTrail && offRouteTrail.length > 0 ? offRouteTrail[0]! : livePosition;
    const livePt = toSvg(from.x, from.y);
    if (basePts.length < 2) return [livePt, ...basePts];

    // Project livePt perpendicularly onto the closest corridor route segment to eliminate diagonal V-shapes
    let bestDistSq = Infinity;
    let bestSegIndex = 0;
    let bestProjPoint: [number, number] = basePts[0]!;

    for (let i = 0; i < basePts.length - 1; i++) {
      const p1 = basePts[i]!;
      const p2 = basePts[i + 1]!;
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const l2 = dx * dx + dy * dy;

      let t = 0;
      if (l2 > 0) {
        t = Math.max(0, Math.min(1, ((livePt[0] - p1[0]) * dx + (livePt[1] - p1[1]) * dy) / l2));
      }

      const qx = p1[0] + t * dx;
      const qy = p1[1] + t * dy;
      const distSq = (livePt[0] - qx) ** 2 + (livePt[1] - qy) ** 2;

      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestSegIndex = i;
        bestProjPoint = [qx, qy];
      }
    }

    // Build straight path: Live Position ("You") -> Projected Corridor Point -> Remaining Route Nodes
    const remaining = basePts.slice(bestSegIndex + 1);

    // Strict Corridor Centerline Constraint:
    // If livePt is > 30 SVG units (~3 meters) away from corridor centerline, clamp start directly
    // to bestProjPoint on corridor centerline so the blue line NEVER strays outside the corridor!
    const distMeters = Math.sqrt(bestDistSq) / 10.0;
    const startPt: [number, number] = distMeters > 3.0 ? bestProjPoint : livePt;
    const pts: [number, number][] = [startPt];

    if (startPt !== bestProjPoint && Math.hypot(livePt[0] - bestProjPoint[0], livePt[1] - bestProjPoint[1]) > 0.5) {
      pts.push(bestProjPoint);
    }
    for (const pt of remaining) {
      const last = pts[pts.length - 1]!;
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.5) {
        pts.push(pt);
      }
    }
    return pts;
  }, [activeSegment, toSvg, livePosition, offRouteTrail, floor.order]);

  const origin0 = showOrigin ? activeSegment[0] : null;

  // Destination SVG position
  const destWp = segment.find(w => w.locationId === destinationLocationId);
  const destPt = destWp ? toSvg(destWp.x, destWp.y) : null;

  // toLocationId → step (server-provided direction, if any).
  // Indexed by toLocationId because the turn step's toLocationId IS the junction node
  // where the turn physically occurs. fromLocationId is the start of the corridor
  // BEFORE the turn — showing a badge there would place it next to "You" or the
  // previous named room, not at the actual bend in the path.
  const turnAtJunction = useMemo(() => {
    const m: Record<string, RouteStep> = {};
    for (const s of steps) if (s.toLocationId && isMeaningful(s)) m[s.toLocationId] = s;
    return m;
  }, [steps]);

  // Geometry-based turn direction computed from waypoint angles.
  // Works even when the server does not set edge.direction in the graph.
  // SVG Y-axis is down, so dAngle > 0 = clockwise = right turn visually.
  // Geometry-based turn detection. Stores direction + incoming angle so the
  // renderer can place the badge on the OUTSIDE of the curve.
  const geomTurns = useMemo(() => {
    const m: Record<string, { direction: Direction; inAngle: number }> = {};
    for (let i = 1; i < segment.length - 1; i++) {
      const prev = segment[i - 1], curr = segment[i], next = segment[i + 1];
      if (!prev || !curr || !next) continue;
      const dx1 = curr.x - prev.x, dy1 = curr.y - prev.y;
      const dx2 = next.x - curr.x, dy2 = next.y - curr.y;
      const a1 = Math.atan2(dy1, dx1), a2 = Math.atan2(dy2, dx2);
      let da = a2 - a1;
      if (da >  Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      const abs = Math.abs(da);
      // 0.698 rad ≈ 40° — matches the server-side TURN_THRESHOLD_DEG so the map
      // shows badges for exactly the same turns that appear in the text steps.
      if (abs < 0.698) continue;
      const right = da > 0;
      const direction: Direction =
        abs > 2.36 ? 'u-turn' :
        abs > 1.05 ? (right ? 'right' : 'left') :
                     (right ? 'slight-right' : 'slight-left');
      m[curr.locationId] = { direction, inAngle: a1 };
    }
    return m;
  }, [segment]);

  // floor id → RouteFloor (for transition labels)
  const floorById = useMemo(() => {
    const m: Record<string, RouteFloor> = {};
    for (const f of floors) m[f.id] = f;
    return m;
  }, [floors]);

  // Waypoints on this floor that are lift/stairs departure OR arrival nodes
  const floorTransitions = useMemo(() => {
    return activeSegment
      .map((w, idx) => {
        // Departing this floor via lift/stairs
        const departStep = steps.find(
          s => s.fromLocationId === w.locationId && (s.type === 'lift' || s.type === 'stairs')
        );
        // Arriving on this floor via lift/stairs (entry node)
        const arriveStep = steps.find(
          s => s.toLocationId === w.locationId && (s.type === 'lift' || s.type === 'stairs')
        );
        const step = departStep ?? arriveStep;
        if (!step) return null;

        const globalIdx = waypoints.findIndex(wp => wp.locationId === w.locationId);
        if (departStep) {
          // Show the floor we're going TO
          const nextWp = waypoints.slice(globalIdx + 1).find(wp => wp.floorId !== floor.id);
          const nextFloorName = nextWp ? floorById[nextWp.floorId]?.name : undefined;
          return { wp: w, step: departStep, nextFloorName, segIdx: idx };
        } else {
          // Show the floor we came FROM
          const prevWp = [...waypoints].slice(0, globalIdx).reverse().find(wp => wp.floorId !== floor.id);
          const nextFloorName = prevWp ? floorById[prevWp.floorId]?.name : undefined;
          return { wp: w, step: arriveStep!, nextFloorName, segIdx: idx };
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeSegment, steps, waypoints, floor.id, floorById]);

  // Named rooms/depts that are spatially close to the route corridor.
  // Proximity-based (not edge-based) so it works regardless of ID alignment.
  // Threshold: 8 SVG units ≈ 8% of floor width — captures rooms directly
  // off the corridor without pulling in distant unrelated spaces.
  const nearbyRooms = useMemo(() => {
    if (!graphLocations.length || !activeSegment.length) return [];
    const routeIds  = new Set(activeSegment.map(w => w.locationId));
    const skipTypes = new Set(['junction', 'corridor', 'door', 'lift', 'stairs', 'ramp']);
    const skipIds   = new Set<string>([
      destinationLocationId ?? '',
      ...floorTransitions.map(ft => ft.wp.locationId),
    ]);
    const routePts = activeSegment.map(w => ({ x: w.x * 100, y: w.y * SY }));
    return graphLocations
      .filter(loc => {
        if (routeIds.has(loc.id) || skipIds.has(loc.id) || !loc.name) return false;
        if (skipTypes.has((loc.type ?? '').toLowerCase())) return false;
        const lx = loc.x * 100, ly = loc.y * SY;
        return routePts.some(p => Math.hypot(lx - p.x, ly - p.y) < 15);
      })
      .slice(0, 14);
  }, [graphLocations, activeSegment, destinationLocationId, floorTransitions]);

  const pathD = routePts.length >= 2 ? straightPath(routePts) : null;

  // Drawing mode: what's "around you". With a route: the route from your
  // position to the destination. Without: the spot you're standing on.
  const metre = 100 / (floor.widthMeters || 50);          // map units per metre
  const hereXY: [number, number] | null = livePosition
    ? toSvg(livePosition.x, livePosition.y)
    : origin0 ? toSvg(origin0.x, origin0.y) : null;
  const nearRoute = useCallback((x: number, y: number, bufferM: number) => {
    const b = bufferM * metre;
    if (routePts.length >= 2) {
      for (let i = 0; i < routePts.length - 1; i++) {
        const [ax, ay] = routePts[i]!, [bx, by] = routePts[i + 1]!;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        if (Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) <= b) return true;
      }
      return false;
    }
    return hereXY ? Math.hypot(x - hereXY[0], y - hereXY[1]) <= b * 1.3 : false;
  }, [routePts, metre, hereXY?.[0], hereXY?.[1]]);
  const origin      = showOrigin ? activeSegment[0] : null;
  const destination = destWp ?? null;
  const pathLen     = 1000;
  const hasGraph    = graphLocations.length > 0;
  const hasFloorChange = steps.some(s => s.type==='lift' || s.type==='stairs');
  const fid = floor.id.replace(/[^a-zA-Z0-9]/g,'');

  if (segment.length===0 && !hasGraph) {
    return (
      <div className="flex h-56 w-full items-center justify-center rounded-2xl text-sm" style={{ background:P.bg, color:P.panelText }}>
        No route data for {floor.name}
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden ${
        autoFullscreen
          ? 'rounded-none border-0 shadow-none'
          : fullscreen
            ? 'w-full grid h-full grid-rows-[1fr_auto] rounded-none border-0 shadow-none'
            : 'w-full rounded-2xl border shadow-2xl'
      }`}
      style={{
        background: sheet ? SHEET.bg : light ? LIGHT.bg : P.bg,
        borderColor: P.panelBorder,
        ...(autoFullscreen ? {
          position: 'fixed' as const,
          inset: 0,
          zIndex: 50,
          display: 'flex',
          flexDirection: 'column' as const,
        } : {}),
      }}
    >

      {/* Floor badge */}
      <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-lg backdrop-blur-md"
        style={{ background:P.panelBg, borderColor:P.panelBorder, color:P.panelText }}>
        <span className="flex h-5 w-5 items-center justify-center rounded-full"
          style={{ background:`linear-gradient(135deg, ${P.routeFrom}, ${P.routeTo})` }}>
          <Layers className="h-3 w-3 text-white" />
        </span>
        <span style={{ color:P.chipText }}>Floor {floor.name}</span>
      </div>

      {/* Zoom controls
          When fullscreen=true, NavigatePage owns the top-right corner (X + floor switcher).
          Move SchematicMap's mobile controls to bottom-right above the legend to avoid
          all conflicts. Desktop controls stay top-right (they're sm:flex, not shown on mobile). */}
      <div className={`absolute right-3 z-10 flex flex-col gap-1 ${fullscreen ? 'bottom-14' : 'top-3'}`}>
        {/* Desktop: +  −  3D  reset */}
        {([
          { icon:<Plus className="h-3.5 w-3.5"/>,      fn:zoomIn,     title:'Zoom in',       active:false },
          { icon:<Minus className="h-3.5 w-3.5"/>,     fn:zoomOut,    title:'Zoom out',      active:false },
          { icon:<Box className="h-3.5 w-3.5"/>,       fn:toggleTilt, title:'Toggle 3D tilt',active:tilt>0 },
          { icon:<RotateCcw className="h-3.5 w-3.5"/>, fn:resetCamera,title:'Reset',          active:false },
          ...(light ? [] : [{
            icon: mode === 'dark' ? <Sun className="h-3.5 w-3.5"/> : <Moon className="h-3.5 w-3.5"/>,
            fn: toggleMode, title: mode === 'dark' ? 'Simple light map' : 'Dark map', active: false,
          }]),
        ]).map(({icon,fn,title,active}) => (
          <button key={title} aria-label={title} title={title} onClick={fn}
            className="hidden sm:flex h-8 w-8 items-center justify-center rounded-xl border shadow-md backdrop-blur-md transition-transform hover:scale-105"
            style={{
              background:P.panelBg,
              color: active ? P.panelActive : P.panelText,
              borderColor: active ? P.panelActive : P.panelBorder,
            }}>
            {icon}
          </button>
        ))}
        {/* Mobile: compass + 3D tilt + theme */}
        <button aria-label="Reset view" onClick={resetCamera}
          className="sm:hidden flex h-9 w-9 items-center justify-center rounded-xl border shadow-md backdrop-blur-md"
          style={{ background:P.panelBg, borderColor:P.panelBorder }}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
            <circle cx="8" cy="8" r="7" fill="none" stroke={P.panelBorder} strokeWidth="1"/>
            <g transform={`rotate(${-rotation}, 8, 8)`}>
              <path d="M8 2 L9.6 8 L8 7 L6.4 8 Z" fill="#ef4444"/>
              <path d="M8 14 L9.6 8 L8 9 L6.4 8 Z" fill={P.panelText}/>
            </g>
          </svg>
        </button>
        <button aria-label="Toggle 3D tilt" onClick={toggleTilt}
          className="sm:hidden flex h-9 w-9 items-center justify-center rounded-xl border shadow-md backdrop-blur-md transition-colors"
          style={{
            background:P.panelBg,
            borderColor: tilt > 0 ? P.panelActive : P.panelBorder,
            color: tilt > 0 ? P.panelActive : P.panelText,
          }}>
          <Box className="h-4 w-4"/>
        </button>
        {!light && (
          <button aria-label={mode === 'dark' ? 'Simple light map' : 'Dark map'} onClick={toggleMode}
            className="sm:hidden flex h-9 w-9 items-center justify-center rounded-xl border shadow-md backdrop-blur-md"
            style={{ background:P.panelBg, borderColor:P.panelBorder, color:P.panelText }}>
            {mode === 'dark' ? <Sun className="h-4 w-4"/> : <Moon className="h-4 w-4"/>}
          </button>
        )}
        {/* Red exit-fullscreen X — only when SchematicMap self-expanded via pinch
            AND we're not already inside NavigatePage's fullscreen overlay (it has its own X) */}
        {autoFullscreen && !fullscreen && (
          <button aria-label="Exit fullscreen" onClick={resetCamera}
            className="sm:hidden flex h-9 w-9 items-center justify-center rounded-xl border border-red-500/40 shadow-md backdrop-blur-md transition-colors"
            style={{ background:P.panelBg, color:'#f87171' }}>
            <X className="h-4 w-4"/>
          </button>
        )}
        {onExpand && (
          <button aria-label="Expand map" onClick={onExpand}
            className="sm:hidden flex h-9 w-9 items-center justify-center rounded-xl border shadow-md backdrop-blur-md transition-colors"
            style={{ background:P.panelBg, borderColor:P.panelBorder, color:P.panelActive }}>
            <Maximize2 className="h-4 w-4"/>
          </button>
        )}
      </div>

      {/* Perspective tilt wrapper — everything inside tilts together as one unit */}
      <div style={{
        perspective: '1200px',
        perspectiveOrigin: '50% 50%',
        overflow: 'hidden',
        ...(autoFullscreen ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' as const } : {}),
      }}>
      <svg
        ref={svgRef}
        viewBox={viewBox}
        preserveAspectRatio={autoFullscreen ? "none" : "xMidYMid meet"}
        className="block w-full cursor-grab active:cursor-grabbing select-none touch-none"
        style={{
          ...(autoFullscreen
            ? { display: 'block', width: '100%', flex: 1, minHeight: 0 }
            : fullscreen
              ? { display: 'block', width: '100%', height: '100%' }
              : { minHeight: 300 }),
          transform: `rotateX(${tilt}deg)`,
          transformOrigin: '50% 60%',
          transition: 'transform 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
        aria-label={`Route map on ${floor.name}`}
        onWheel={onWheel}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}    onPointerLeave={onPointerUp}
      >
        {sheet && (
          <defs>
            {/* Soft dotted "paper" around the building */}
            <pattern id={`sd-${fid}`} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
              <rect width="2.4" height="2.4" fill={SHEET.bg}/>
              <circle cx="1.2" cy="1.2" r="0.16" fill="#dde1e6"/>
            </pattern>
            {/* Building "card" shadow */}
            <filter id={`bs-${fid}`} x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow dx="0" dy={4 * unitsPerPx} stdDeviation={6 * unitsPerPx} floodColor="#3c4043" floodOpacity="0.22"/>
            </filter>
            {/* Chip / badge shadow */}
            <filter id={`cs-${fid}`} x="-30%" y="-60%" width="160%" height="220%">
              <feDropShadow dx="0" dy={1.2 * unitsPerPx} stdDeviation={1.6 * unitsPerPx} floodColor="#3c4043" floodOpacity="0.28"/>
            </filter>
          </defs>
        )}
        <defs>
          {/* Lift icon — diagonal button-press 3D gradient */}
          <linearGradient id={`lift-lg-${fid}`} x1="15%" y1="15%" x2="85%" y2="85%">
            <stop offset="0%"   stopColor="rgba(255,255,255,0.42)"/>
            <stop offset="100%" stopColor="rgba(0,0,0,0.34)"/>
          </linearGradient>
          {/* Pin — side shading (darker edges, hint of right-side light) */}
          <linearGradient id={`pin-lg-${fid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%"   stopColor="rgba(0,0,0,0.44)"/>
            <stop offset="32%"  stopColor="rgba(0,0,0,0.04)"/>
            <stop offset="68%"  stopColor="rgba(255,255,255,0.14)"/>
            <stop offset="100%" stopColor="rgba(0,0,0,0.34)"/>
          </linearGradient>
          {/* Pin — top specular highlight */}
          <radialGradient id={`pin-rg-${fid}`} cx="44%" cy="15%" r="52%">
            <stop offset="0%"   stopColor="rgba(255,255,255,0.62)"/>
            <stop offset="55%"  stopColor="rgba(255,255,255,0.0)"/>
            <stop offset="100%" stopColor="rgba(0,0,0,0)"/>
          </radialGradient>
          {/* Pin + Lift animation keyframes */}
          <style>{`
            @keyframes pin-spin-${fid} {
              0%, 100% { transform: perspective(120px) rotateY(-38deg); }
              50%      { transform: perspective(120px) rotateY( 38deg); }
            }
            .pin-spin-${fid} {
              transform-box: fill-box;
              transform-origin: 50% 100%;
              animation: pin-spin-${fid} 4s ease-in-out infinite;
            }
            @keyframes lift-spin-${fid} {
              0%, 100% { transform: perspective(140px) rotateY(-32deg); }
              50%      { transform: perspective(140px) rotateY( 32deg); }
            }
            .lift-spin-${fid} {
              transform-box: fill-box;
              transform-origin: 50% 50%;
              animation: lift-spin-${fid} 5s ease-in-out infinite;
            }
          `}</style>
        </defs>

        {/* Indoor theme (floor-plan image mode): grid backdrop, light pool,
            floor slab, plan lines recoloured to the theme, route gradient. */}
        {!light && (() => {
          const [wr, wg, wb] = rgbUnit(P.walls);
          const glow = P.wallGlow ? rgbUnit(P.wallGlow) : null;
          const [r0, r1] = [routePts[0], routePts[routePts.length - 1]];
          return (
            <defs>
              <pattern id={`ig-${fid}`} width="4" height="4" patternUnits="userSpaceOnUse">
                <rect width="4" height="4" fill={P.bg}/>
                <circle cx="2" cy="2" r="0.18" fill={P.grid}/>
              </pattern>
              <radialGradient id={`ip-${fid}`} cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor={P.glow} stopOpacity={mode === 'dark' ? 0.45 : 0.6}/>
                <stop offset="100%" stopColor={P.glow} stopOpacity={0}/>
              </radialGradient>
              <linearGradient id={`is-${fid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={P.slabTop}/>
                <stop offset="100%" stopColor={P.slabBottom}/>
              </linearGradient>
              <filter id={`ish-${fid}`} x="-10%" y="-10%" width="120%" height="120%">
                <feDropShadow dx="0" dy="1.2" stdDeviation="2.2"
                  floodColor={mode === 'dark' ? P.slabEdge : '#0f172a'} floodOpacity={mode === 'dark' ? 0.22 : 0.16}/>
              </filter>
              {/* Plan → theme lines: paper goes transparent, ink takes the wall
                  colour (alpha = darkness), with an optional soft glow. */}
              <filter id={`iw-${fid}`} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
                <feFlood floodColor="#ffffff" result="paper"/>
                <feComposite in="SourceGraphic" in2="paper" operator="over" result="flat"/>
                <feColorMatrix in="flat" type="matrix" result="ink"
                  values={`0 0 0 0 ${wr}  0 0 0 0 ${wg}  0 0 0 0 ${wb}  -0.2126 -0.7152 -0.0722 0 1`}/>
                <feComponentTransfer in="ink" result="lines">
                  <feFuncA type="linear" slope="1.6" intercept="-0.12"/>
                </feComponentTransfer>
                {glow && (
                  <>
                    {/* ~2.5 screen px at every zoom, so lines stay crisp */}
                    <feGaussianBlur in="lines" stdDeviation={Math.max(0.05, 2.5 * unitsPerPx)} result="blur"/>
                    <feColorMatrix in="blur" type="matrix" result="halo"
                      values={`0 0 0 0 ${glow[0]}  0 0 0 0 ${glow[1]}  0 0 0 0 ${glow[2]}  0 0 0 0.9 0`}/>
                    <feMerge><feMergeNode in="halo"/><feMergeNode in="lines"/></feMerge>
                  </>
                )}
              </filter>
              {r0 && r1 && (
                <linearGradient id={`ir-${fid}`} gradientUnits="userSpaceOnUse"
                  x1={r0[0]} y1={r0[1]} x2={r1[0] === r0[0] && r1[1] === r0[1] ? r1[0] + 1 : r1[0]} y2={r1[1]}>
                  <stop offset="0%" stopColor={P.routeFrom}/>
                  <stop offset="100%" stopColor={P.routeTo}/>
                </linearGradient>
              )}
              <filter id={`ic-${fid}`} x="-30%" y="-60%" width="160%" height="220%">
                <feDropShadow dx="0" dy={1.5 * unitsPerPx} stdDeviation={2 * unitsPerPx}
                  floodColor="#000000" floodOpacity={mode === 'dark' ? 0.55 : 0.18}/>
              </filter>
            </defs>
          );
        })()}

        {/* Static background — sits outside the rotating group so it always
            fills the SVG element regardless of rotation angle. */}
        <rect x="-15" y="-15" width="130" height={SY + 30} fill={sheet ? `url(#sd-${fid})` : light ? LIGHT.bg : `url(#ig-${fid})`}/>

        {/* All map content rotates as one group around the screen centre.
            viewCx/viewCy are the SVG-coordinate centre of the visible viewport,
            so the map always pivots around the middle of the screen. */}
        <g ref={mapGRef}
           transform={rotation !== 0 ? `rotate(${rotation}, ${viewCx}, ${viewCy})` : undefined}>

        {/* ══════════════════════════════════════════════════════════════
            LAYER 0 — Floor slab + floor plan, in the indoor theme
            ══════════════════════════════════════════════════════════════ */}
        {floor.planUrl && !light && (
          <g key="plan">
            <ellipse cx="50" cy={SY / 2} rx="78" ry={SY * 0.78} fill={`url(#ip-${fid})`}/>
            <rect x="-2" y="-2" width="104" height={SY + 4} rx="2.2"
              fill={`url(#is-${fid})`} filter={`url(#ish-${fid})`}
              stroke={P.slabEdge} strokeOpacity={mode === 'dark' ? 0.35 : 0.5} strokeWidth={sw * 0.08}/>
            <image
              href={toDisplayUrl(floor.planUrl)}
              x="0" y="0" width="100" height={SY}
              preserveAspectRatio="none"
              opacity={floor.mapStyle === 'color' ? 0.95 : 1}
              filter={floor.mapStyle === 'color' ? undefined : `url(#iw-${fid})`}
            />
          </g>
        )}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 0V — Vector floor map (Google-style rooms)
            ══════════════════════════════════════════════════════════════ */}
        {sheet && (
          <g key="sheet-map">
            {sheet.outline.map((poly, i) => (
              <path key={`sol-${i}`} fill={SHEET.floor} stroke={SHEET.outline} strokeWidth={sw * 0.2}
                filter={`url(#bs-${fid})`}
                strokeLinejoin="round"
                d={poly.map(([x, y], j) => `${j ? 'L' : 'M'}${(x / 100).toFixed(2)},${((y / 10000) * SY).toFixed(2)}`).join(' ') + ' Z'}/>
            ))}
            {/* Google-style focus: the band along your route (or around you)
                stays crisp; the rest of the building fades back. */}
            <defs>
              <filter id={`fb-${fid}`} x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation={FOCUS_BUFFER_M * metre * 0.35}/>
              </filter>
              <mask id={`fm-${fid}`} maskUnits="userSpaceOnUse" x="-15" y="-15" width="130" height={SY + 30}>
                <rect x="-15" y="-15" width="130" height={SY + 30} fill="#7a7a7a"/>
                <g filter={`url(#fb-${fid})`}>
                  {pathD
                    ? <path d={pathD} fill="none" stroke="#fff" strokeWidth={FOCUS_BUFFER_M * metre * 2}
                        strokeLinecap="round" strokeLinejoin="round"/>
                    : hereXY && <circle cx={hereXY[0]} cy={hereXY[1]} r={FOCUS_BUFFER_M * metre * 1.6} fill="#fff"/>}
                </g>
              </mask>
            </defs>
            {/* The drawing's own linework, 0..10000 units scaled to the map.
                non-scaling-stroke keeps lines crisp at every zoom. */}
            <g mask={`url(#fm-${fid})`}>
            <g transform={`scale(${100 / 10000} ${SY / 10000})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
              {SHEET_LAYERS.map(({ key, color, width, minZoom }) => {
                const d = sheet.layers?.[key];
                if (!d) return null;
                const fade = minZoom ? Math.max(0, Math.min(1, (zoom - minZoom + 0.6) / 0.6)) : 1;
                if (fade <= 0) return null;
                return (
                  <path key={`sl-${key}`} d={d} stroke={color} strokeWidth={width(zoom)} opacity={fade}
                    vectorEffect="non-scaling-stroke"/>
                );
              })}
            </g>
            </g>
          </g>
        )}
        {vectorMap?.rooms && (
          <g key="vector-map">
            {vectorMap.outline.map((poly, i) => (
              <path key={`ol-${i}`} d={polyPath(poly, toSvg)} fill={LIGHT.building}
                stroke={LIGHT.buildingStroke} strokeWidth={sw * 0.35} strokeLinejoin="round"/>
            ))}
            {/* Biggest first: a corridor's outline can wrap around the rooms
                beside it, so rooms must be painted on top of it. */}
            {[...vectorMap.rooms].sort((a, b) => b.areaSqft - a.areaSqft).map((r, i) => (
              <path key={`rm-${i}`} d={polyPath(r.poly, toSvg)} fill={roomFill(r)}
                stroke={r.kind === 'corridor' ? 'none' : LIGHT.roomStroke}
                strokeWidth={sw * 0.12} strokeLinejoin="round"/>
            ))}
          </g>
        )}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 1 — Corridor network edges (only when no floor plan)
            When a floor plan SVG is present the wall geometry already
            provides spatial context; the edge mesh just adds noise.
            ══════════════════════════════════════════════════════════════ */}
        {hasGraph && !floor.planUrl && (
          <g opacity={0.55}>
            {graphEdges.map(e => {
              const from = locById[e.fromLocationId], to = locById[e.toLocationId];
              if (!from || !to) return null;
              const [x1,y1] = toSvg(from.x, from.y), [x2,y2] = toSvg(to.x, to.y);
              const isLiftEdge = e.type==='lift'||e.type==='stairs'||e.type==='ramp';
              const stroke = isLiftEdge ? '#2a4a70' : NET.walkStroke;
              return (
                <line key={`e-${e.id}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  stroke={stroke} strokeWidth={sw * 0.45} strokeLinecap="round"/>
              );
            })}
          </g>
        )}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 2 — Active route (vivid blue — primary focus)
            ══════════════════════════════════════════════════════════════ */}
        {pathD && (
          <g>
            {sheet && (
              <>
                <path d={pathD} fill="none" stroke={SHEET.blue} strokeOpacity={0.16}
                  strokeWidth={routeSw * 2.4} strokeLinecap="round" strokeLinejoin="round"/>
                <path d={pathD} fill="none" stroke={SHEET.blueDark} strokeWidth={routeSw * 1.0}
                  strokeLinecap="round" strokeLinejoin="round"/>
              </>
            )}
            {!light && (
              <>
                {/* Soft halo + dark casing so the route lifts off the plan */}
                <path d={pathD} fill="none" stroke={P.routeHalo} strokeOpacity={mode === 'dark' ? 0.3 : 0.18}
                  strokeWidth={routeSw * 2.2} strokeLinecap="round" strokeLinejoin="round"/>
                <path d={pathD} fill="none" stroke={mode === 'dark' ? '#020617' : '#ffffff'} strokeOpacity={0.9}
                  strokeWidth={routeSw * 1.25} strokeLinecap="round" strokeLinejoin="round"/>
              </>
            )}
            {/* Route line — zoom-adaptive width */}
            <path d={pathD} fill="none" stroke={sheet ? SHEET.blue : light ? R.fill : `url(#ir-${fid})`}
              strokeWidth={routeSw * (light ? 0.75 : 1)}
              strokeLinecap="round" strokeLinejoin="round"
              pathLength={pathLen} strokeDasharray={pathLen}
              strokeDashoffset={drawn ? 0 : pathLen}
              style={{ transition: animate ? 'stroke-dashoffset 1.4s cubic-bezier(.4,0,.2,1)' : undefined }}/>
            {/* Live-navigation feel: white dashes flowing toward the destination */}
            {(sheet || !light) && (
              <path d={pathD} fill="none" stroke="#ffffff" strokeOpacity={0.85}
                strokeWidth={routeSw * 0.16} strokeLinecap="round"
                strokeDasharray={`${routeSw * 0.35} ${routeSw * 0.9}`}>
                {!prefersReducedMotion() && (
                  <animate attributeName="stroke-dashoffset" from={`${routeSw * 1.25}`} to="0"
                    dur="0.9s" repeatCount="indefinite"/>
                )}
              </path>
            )}
            {/* Direction chevrons — sized relative to route line */}
            {light && !sheet && activeSegment.slice(0, -1).map((w, i) => {
              const next = activeSegment[i + 1];
              if (!next) return null;
              const [x1, y1] = toSvg(w.x, w.y), [x2, y2] = toSvg(next.x, next.y);
              const angle = Math.atan2(y2 - y1, x2 - x1) * (180 / Math.PI);
              const cs = routeSw * 0.28;
              return (
                <g key={`cv-${i}`} transform={`translate(${(x1+x2)/2},${(y1+y2)/2}) rotate(${angle})`} opacity={0.80}>
                  <path d={`M${-cs},${-cs*0.9} L${cs*0.3},0 L${-cs},${cs*0.9}`} fill="none"
                    stroke={R.chevron} strokeWidth={routeSw * 0.14} strokeLinecap="round" strokeLinejoin="round"/>
                </g>
              );
            })}
          </g>
        )}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 1.5 — Room names (vector map) — bigger rooms first, more
            appear as you zoom in, like Google Maps
            ══════════════════════════════════════════════════════════════ */}
        {sheet?.texts && (() => {
          // The drawing's own text, upright on screen at a fixed readable size
          // (like Google Maps). Room names first, longest first; sizes, areas
          // and short codes (OTS, SHE…) only once zoomed in. A label that would
          // overlap one already placed is dropped.
          const fsName = 12.5 * unitsPerPx;
          const fsDetail = 10.5 * unitsPerPx;
          const showDetail = false; // sizes / codes are noise while navigating
          const rad = (rotation * Math.PI) / 180;
          const cos = Math.cos(rad), sin = Math.sin(rad);
          const placed: Array<[number, number, number, number]> = [];
          const keepClear = (x: number, y: number, rPx: number) => {
            const dx = x - viewCx, dy = y - viewCy;
            const cx = viewCx + dx * cos - dy * sin, cy = viewCy + dx * sin + dy * cos;
            const r = rPx * unitsPerPx;
            placed.push([cx - r, cy - r, cx + r, cy + r]);
          };
          const youAt = glided ?? origin0;
          if (youAt) { const [x, y] = toSvg(youAt.x, youAt.y); keepClear(x, y, 22); }
          if (destPt) keepClear(destPt[0], destPt[1] - 18 * unitsPerPx, 26);
          const detail = (t: { dim: boolean; minor?: boolean }) => t.dim || !!t.minor;
          const items = sheet.texts
            .filter((t) => (showDetail || !detail(t)) && nearRoute(t.x / 100, (t.y / 10000) * SY, LABEL_BUFFER_M))
            .sort((a, b) => Number(detail(a)) - Number(detail(b)) || b.t.length - a.t.length)
            .map((t) => {
              const lx = t.x / 100, ly = (t.y / 10000) * SY;
              const one = t.t.replace(/\n/g, ' ');
              const lines = [one.length > 30 ? `${one.slice(0, 29)}…` : one];
              const fs = detail(t) ? fsDetail : fsName;
              const icon = roomEmoji(one);
              const hw = (lines[0]!.length * fs * 0.56 + (icon ? fs * 1.35 : 0)) / 2 + fs * 0.75;
              const hh = fs * 0.95;
              const dx = lx - viewCx, dy = ly - viewCy;
              const cx = viewCx + dx * cos - dy * sin, cy = viewCy + dx * sin + dy * cos;
              const box: [number, number, number, number] = [cx - hw, cy - hh, cx + hw, cy + hh];
              if (placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) return null;
              placed.push(box);
              return { d: detail(t), lx, ly, lines, fs, icon, hw, hh };
            })
            .filter(Boolean) as Array<{ d: boolean; lx: number; ly: number; lines: string[]; fs: number; icon: string; hw: number; hh: number }>;
          return (
            <g key="sheet-text" pointerEvents="none">
              {items.map(({ d, lx, ly, lines, fs, icon, hw, hh }, i) => (
                // A white rounded chip: emoji + name, always upright.
                <g key={`st-${i}`} transform={`rotate(${-rotation}, ${lx}, ${ly})`}>
                  <rect x={lx - hw} y={ly - hh} width={hw * 2} height={hh * 2} rx={hh}
                    fill="#ffffff" stroke="#e0e3e7" strokeWidth={unitsPerPx}
                    filter={`url(#cs-${fid})`}/>
                  {icon && (
                    <text x={lx - hw + fs * 0.55 + fs * 0.62} y={ly} textAnchor="middle"
                      dominantBaseline="central" fontSize={fs * 1.05}>{icon}</text>
                  )}
                  <text x={lx + (icon ? fs * 0.62 : 0)} y={ly} textAnchor="middle" dominantBaseline="central"
                    fontSize={fs} fontWeight={d ? 400 : 500} fill={d ? SHEET.dim : SHEET.name}>
                    {lines[0]}
                  </text>
                </g>
              ))}
            </g>
          );
        })()}
        {vectorMap?.rooms && (() => {
          // Area (sq ft) a room needs before its name shows at this zoom.
          const minArea = 2600 / (zoom * zoom);
          const fs = sw * (isDesktop ? 0.62 : 0.72);
          // Labels stay upright on screen while the map rotates, so check
          // collisions in screen orientation. Bigger rooms win; a name that
          // would overlap an already-placed one is dropped (like Google Maps).
          const rad = (rotation * Math.PI) / 180;
          const cos = Math.cos(rad), sin = Math.sin(rad);
          const placed: Array<[number, number, number, number]> = [];
          const shown = [...(vectorMap.rooms ?? [])]
            .filter((r) => r.name && r.kind !== 'corridor' && r.areaSqft >= minArea)
            .sort((p, q) => q.areaSqft - p.areaSqft)
            .map((r) => {
              const [lx, ly] = toSvg(r.labelAt[0], r.labelAt[1]);
              const text = r.name.length > 26 ? `${r.name.slice(0, 25)}…` : r.name;
              const dx = lx - viewCx, dy = ly - viewCy;
              const cx = viewCx + dx * cos - dy * sin;
              const cy = viewCy + dx * sin + dy * cos;
              const hw = (text.length * fs * 0.56) / 2 + fs * 0.3;
              const hh = fs * 0.75;
              const box: [number, number, number, number] = [cx - hw, cy - hh, cx + hw, cy + hh];
              if (placed.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) return null;
              placed.push(box);
              return { r, lx, ly, text };
            })
            .filter(Boolean) as Array<{ r: VectorRoom; lx: number; ly: number; text: string }>;
          return (
            <g key="room-names" pointerEvents="none">
              {shown.map(({ lx, ly, text }, i) => {
                return (
                  <g key={`rn-${i}`} transform={`rotate(${-rotation}, ${lx}, ${ly})`}>
                    <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                      fontSize={fs} fontWeight={500} fill={LIGHT.label}
                      stroke={LIGHT.labelHalo} strokeWidth={fs * 0.28} paintOrder="stroke">
                      {text}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })()}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 2.2 — Wrong-way trail (red): from the point where the
            patient left the route to where they are now
            ══════════════════════════════════════════════════════════════ */}
        {offRouteTrail && offRouteTrail.length >= 2 && (() => {
          const pts = offRouteTrail.map((p) => toSvg(p.x, p.y));
          // The live marker glides; end the trail on it so they stay joined.
          if (glided) pts[pts.length - 1] = toSvg(glided.x, glided.y);
          const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
          const [sx, sy] = pts[0]!;
          const r = routeSw * 0.45;
          return (
            <g key="off-route-trail" aria-label="Wrong way taken">
              <path d={d} fill="none" stroke="#7f1d1d" strokeOpacity={0.55} strokeWidth={routeSw * 0.95}
                strokeLinecap="round" strokeLinejoin="round" />
              <path d={d} fill="none" stroke="#ef4444" strokeWidth={routeSw * 0.62}
                strokeLinecap="round" strokeLinejoin="round" />
              {/* Where they left the route (label below: turn badges sit above the route) */}
              <circle cx={sx} cy={sy} r={r} fill="#fff" stroke="#ef4444" strokeWidth={routeSw * 0.22} />
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <text x={sx} y={sy + r * 3.2} textAnchor="middle" fontSize={sw * 0.95} fontWeight={700}
                  fill={!light && mode === 'light' ? '#b91c1c' : '#fca5a5'}
                  stroke={light ? '#0b1221' : P.bg} strokeWidth={sw * 0.25} paintOrder="stroke">
                  Left route here
                </text>
              </g>
            </g>
          );
        })()}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 2.5 — Waypoint room labels (named intermediate stops)
            Show a small name pill above each route waypoint that has a
            meaningful room name (not junctions or door nodes).
            Origin and destination have their own dedicated pins.
            ══════════════════════════════════════════════════════════════ */}
        {activeSegment.map((w, idx) => {
          const isOrigin = idx === 0 && showOrigin;
          const isDest   = w.locationId === destinationLocationId;
          if (isOrigin || isDest) return null;
          // Skip junctions, doors, corridors, and lift/stairs (they get their own 3D icon)
          const t = (w.type ?? '').toLowerCase();
          if (t === 'junction' || t === 'door' || t === 'corridor' ||
              t === 'lift' || t === 'stairs' || t === 'ramp' || !w.name) return null;

          const [sx, sy] = toSvg(w.x, w.y);
          const lbl   = w.name.length > 20 ? w.name.slice(0, 18) + '…' : w.name;
          const fSize = labelMd;
          const pW    = lbl.length * fSize * 0.58 + sw * 1.4;
          const pH    = fSize * 1.65;
          // Flip below when near top edge
          const nearTop = sy < vbY + vbH * 0.25;
          const lY = nearTop ? sy + sw * 0.9 : sy - pH - sw * 0.7;

          return (
            <g key={`wlbl-${w.locationId}`}>
              {/* Small dot on route */}
              <circle cx={sx} cy={sy} r={sw * 0.55} fill={light ? R.fill : P.routeTo} opacity={0.9}
                stroke={light ? undefined : P.chipBg} strokeWidth={sw * 0.15}/>
              {/* Name pill — counter-rotated so it stays upright when map is rotated */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <g transform={`translate(${sx - pW / 2},${lY})`}>
                  <rect x={0} y={0} width={pW} height={pH} rx={pH / 2}
                    fill={light ? 'rgba(8,21,48,0.88)' : P.chipBg} stroke={light ? R.fill : P.routeTo}
                    strokeWidth={light ? 0.5 : sw * 0.07} opacity={0.95}
                    filter={light ? undefined : `url(#ic-${fid})`}/>
                  <text x={pW / 2} y={pH / 2} textAnchor="middle" dominantBaseline="central"
                    fontSize={fSize} fontWeight="600" fill={light ? '#93c5fd' : P.chipText}>{lbl}</text>
                </g>
              </g>
            </g>
          );
        })}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 2.8 — Nearby connected room / department icons
            3-D sphere with initials + name label; same bob+spin style as lift.
            Only rooms that branch off the route corridor are shown.
            ══════════════════════════════════════════════════════════════ */}
        {!light && nearbyRooms.map(loc => {
          const [sx, sy] = toSvg(loc.x, loc.y);
          // Room chip: emoji + name, upright, like a map place label.
          const lbl    = loc.name.length > 18 ? loc.name.slice(0, 16) + '…' : loc.name;
          const fs     = labelSm * 0.92;
          const icon   = roomEmoji(loc.name);
          const hw     = (lbl.length * fs * 0.56 + (icon ? fs * 1.4 : 0)) / 2 + fs * 0.7;
          const hh     = fs * 0.95;
          return (
            <g key={`nr-${loc.id}`} transform={`rotate(${-rotation}, ${sx}, ${sy})`} pointerEvents="none">
              <rect x={sx - hw} y={sy - hh} width={hw * 2} height={hh * 2} rx={hh}
                fill={P.chipBg} stroke={P.chipBorder} strokeWidth={fs * 0.06}
                filter={`url(#ic-${fid})`}/>
              {icon && (
                <text x={sx - hw + fs * 1.15} y={sy} textAnchor="middle" dominantBaseline="central"
                  fontSize={fs * 1.02}>{icon}</text>
              )}
              <text x={sx + (icon ? fs * 0.7 : 0)} y={sy} textAnchor="middle" dominantBaseline="central"
                fontSize={fs} fontWeight="600" fill={P.chipText}>
                {lbl}
              </text>
            </g>
          );
        })}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 3 — Turn direction badges (pill only, no dots/nodes)
            Geometry-derived; deduplicates when waypoints are close together.
            ══════════════════════════════════════════════════════════════ */}
        {(() => {
          const placed: [number, number][] = [];
          return activeSegment.slice(0, -1).map(w => {
            const step = turnAtJunction[w.locationId];
            if (step?.type === 'lift' || step?.type === 'stairs') return null;
            const geom      = geomTurns[w.locationId];
            const direction = step?.direction ?? geom?.direction;
            if (!direction || direction === 'straight') return null;

            const [sx, sy] = toSvg(w.x, w.y);
            if (destPt && Math.hypot(sx - destPt[0], sy - destPt[1]) < sw * 5) return null;

            const isRight = direction === 'right' || direction === 'slight-right';
            const lbl     = dirLabel(direction, step?.type);
            const fSize   = labelLg;
            const gap     = labelLg * 1.74;

            // Turn Right → text on LEFT of node | Turn Left → text on RIGHT of node
            // They occupy opposite sides so they can never overlap each other.
            const tx     = isRight ? sx - gap : sx + gap;
            const anchor = isRight ? 'end'    : 'start';

            // Skip only if same-direction label is already very close
            if (placed.some(([px, py]) => Math.hypot(tx - px, sy - py) < fSize * 6)) return null;
            placed.push([tx, sy]);

            if (!light) {
              // Turn chip: arrow + words, on the outside of the bend.
              const fs  = fSize * 0.95;
              const txt = `${turnGlyph(direction)} ${lbl}`;
              const cw  = txt.length * fs * 0.58 + fs * 1.3;
              const ch  = fs * 1.9;
              const x0  = isRight ? tx - cw : tx;
              return (
                <g key={`td-${w.locationId}`} transform={`rotate(${-rotation}, ${sx}, ${sy})`} pointerEvents="none">
                  <rect x={x0} y={sy - ch / 2} width={cw} height={ch} rx={ch / 2}
                    fill={P.chipBg} stroke={P.turnText} strokeOpacity={0.55} strokeWidth={fs * 0.07}
                    filter={`url(#ic-${fid})`}/>
                  <text x={x0 + cw / 2} y={sy} textAnchor="middle" dominantBaseline="central"
                    fontSize={fs} fontWeight="800" fill={P.turnText}>{txt}</text>
                </g>
              );
            }

            return (
              <g key={`td-${w.locationId}`} transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <text
                  x={tx} y={sy}
                  textAnchor={anchor} dominantBaseline="central"
                  fontSize={fSize} fontWeight="800"
                  fill={R.turnBadge}
                  stroke="rgba(6,14,36,0.92)" strokeWidth={labelLg * 0.61}
                  paintOrder="stroke fill">
                  {lbl}
                </text>
              </g>
            );
          });
        })()}

        {/* ══════════════════════════════════════════════════════════════
            LAYER 4 — You + Destination pins
            When livePosition is active, 'You' follows livePosition dynamically!
            ══════════════════════════════════════════════════════════════ */}

        {/* Google blue dot on the detailed drawing */}
        {sheet && (glided || origin0) ? (() => {
          const p = glided ?? origin0!;
          const [cx, cy] = toSvg(p.x, p.y);
          const dotR = 8 * unitsPerPx;
          const facing = livePosition?.facing;
          const facingDeg = facing && (facing.dx !== 0 || facing.dy !== 0)
            ? (Math.atan2(facing.dx * 100, -facing.dy * SY) * 180) / Math.PI
            : null;
          const acc = livePosition?.accuracyFrac != null ? livePosition.accuracyFrac * 100 : null;
          const beamL = dotR * 4.2;
          const a0 = (-32 * Math.PI) / 180, a1 = (32 * Math.PI) / 180;
          const beam = `M${cx},${cy} L${cx + beamL * Math.sin(a0)},${cy - beamL * Math.cos(a0)} `
            + `A${beamL},${beamL} 0 0 1 ${cx + beamL * Math.sin(a1)},${cy - beamL * Math.cos(a1)} Z`;
          return (
            <g key="you-google">
              <defs>
                <radialGradient id={`beam-${fid}`} cx={cx} cy={cy} r={beamL} gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor={SHEET.blue} stopOpacity={0.55}/>
                  <stop offset="100%" stopColor={SHEET.blue} stopOpacity={0}/>
                </radialGradient>
              </defs>
              {acc != null && acc > dotR * 1.4 && (
                <circle cx={cx} cy={cy} r={acc} fill={SHEET.blue} fillOpacity={0.12}
                  stroke={SHEET.blue} strokeOpacity={0.35} strokeWidth={unitsPerPx}/>
              )}
              {facingDeg != null && (
                <path d={beam} fill={`url(#beam-${fid})`} transform={`rotate(${facingDeg}, ${cx}, ${cy})`}/>
              )}
              {/* Person emoji badge: 🧍 standing, 🚶 walking — faces where you
                  walk (mirrored), stays upright, blue ring (red when off route). */}
              {(() => {
                const walking = !!livePosition?.walking;
                const off = livePosition?.tone === 'off';
                const ring = off ? SHEET.red : SHEET.blue;
                const br = 18 * unitsPerPx;
                const screen = facingDeg != null ? ((facingDeg + rotation) * Math.PI) / 180 : null;
                const mirror = screen != null && Math.sin(screen) > 0.2; // emoji faces left by default
                return (
                  <g transform={`rotate(${-rotation}, ${cx}, ${cy})`}>
                    {!prefersReducedMotion() && (
                      <circle cx={cx} cy={cy} r={br} fill={ring} opacity={0.25}>
                        <animate attributeName="r" values={`${br};${br * 1.7};${br}`} dur="2.2s" repeatCount="indefinite"/>
                        <animate attributeName="opacity" values="0.28;0;0.28" dur="2.2s" repeatCount="indefinite"/>
                      </circle>
                    )}
                    <g>
                      {walking && !prefersReducedMotion() && (
                        <animateTransform attributeName="transform" type="translate"
                          values={`0,0; 0,${-2.5 * unitsPerPx}; 0,0`} dur="0.5s" repeatCount="indefinite"/>
                      )}
                      <circle cx={cx} cy={cy} r={br} fill="#ffffff" stroke={ring} strokeWidth={3 * unitsPerPx}
                        filter={`url(#cs-${fid})`}/>
                      <text x={cx} y={cy + 1 * unitsPerPx} textAnchor="middle" dominantBaseline="central"
                        fontSize={24 * unitsPerPx}
                        transform={mirror ? `translate(${2 * cx}, 0) scale(-1, 1)` : undefined}>
                        {walking ? '🚶' : '🧍'}
                      </text>
                    </g>
                  </g>
                );
              })()}
            </g>
          );
        })() : livePosition && glided ? (() => {
          // Animated cartoon person — walks with real steps, faces travel direction.
          const [lx, ly] = toSvg(glided.x, glided.y);
          const facing = livePosition.facing;
          const facingDeg = facing && (facing.dx !== 0 || facing.dy !== 0)
            ? (Math.atan2(facing.dx * 100, -facing.dy * SY) * 180) / Math.PI
            : null;
          const accuracyR = livePosition.accuracyFrac != null ? livePosition.accuracyFrac * 100 : null;
          return (
            <g key="you-live">
              <WalkingPerson
                cx={lx}
                cy={ly}
                height={sw * (isDesktop ? 3.2 : 3.8)}
                tone={livePosition.tone ?? 'on'}
                walking={!!livePosition.walking}
                facingDeg={facingDeg}
                mapRotation={rotation}
                accuracyR={accuracyR}
                reducedMotion={!!prefersReducedMotion()}
              />
            </g>
          );
        })() : origin && (() => {
          const [sx, sy] = toSvg(origin.x, origin.y);
          const pr = sw * zoom * 0.20;
          const ir = pr * 0.46;
          const bH = isDesktop ? sw * 1.4 : sw * 1.7;
          const bW = isDesktop ? sw * 4.5 : sw * 5.5;
          return (
            <g key="you-static">
              {/* Pulsing ring */}
              <circle cx={sx} cy={sy} r={pr} fill={YOU} opacity={0.08}>
                <animate attributeName="r" values={`${pr};${pr*1.9};${pr}`} dur="2.4s" repeatCount="indefinite"/>
                <animate attributeName="opacity" values="0.12;0;0.12" dur="2.4s" repeatCount="indefinite"/>
              </circle>
              {/* Outer ring */}
              <circle cx={sx} cy={sy} r={pr} fill={light ? '#0e1822' : '#ffffff'} stroke={YOU} strokeWidth={pr * 0.22}/>
              {/* Inner dot */}
              <circle cx={sx} cy={sy} r={ir} fill={YOU}/>
              {/* "You" label chip — counter-rotated to stay upright */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <g transform={`translate(${sx - bW/2},${sy - pr - bH - sw * 0.4})`}>
                  <rect x={0} y={0} width={bW} height={bH} rx={bH/2} fill={YOU}
                    filter={light ? undefined : `url(#ic-${fid})`}/>
                  <text x={bW/2} y={bH/2} textAnchor="middle" dominantBaseline="central"
                    fontSize={labelLg} fontWeight="700" fill="white">You</text>
                </g>
              </g>
            </g>
          );
        })()}

        {/* ── Floor-transition pins (lift / stairs) — 3-D icon ───────────── */}
        {floorTransitions.map(({ wp, step }) => {
          const [sx, sy] = toSvg(wp.x, wp.y);
          const isLift  = step.type === 'lift';

          // Same zoom-responsive formula as destination pin
          const lR = sw * zoom * 0.36;
          const cab = lR * 0.62;   // cabin half-size

          // Lift: elevator button — rounded cabin outline + upward arrow inside
          // (rendered as two separate elements below, not a single path)

          // Stairs: staircase step path
          const stairsIcon = [
            `M${sx - cab*0.85},${sy + cab*0.85}`,
            `L${sx - cab*0.85},${sy + cab*0.20}`,
            `L${sx - cab*0.20},${sy + cab*0.20}`,
            `L${sx - cab*0.20},${sy - cab*0.20}`,
            `L${sx + cab*0.35},${sy - cab*0.20}`,
            `L${sx + cab*0.35},${sy - cab*0.85}`,
            `L${sx + cab*0.85},${sy - cab*0.85}`,
            `L${sx + cab*0.85},${sy + cab*0.85} Z`,
          ].join(' ');

          // Label pill: constant screen size (sw-based) so it's readable at any zoom
          const labelTxt  = wp.name.length > 14 ? wp.name.slice(0, 13) + '…' : wp.name;
          const fSize     = labelLg;
          const pH        = fSize * 1.65;
          const pW        = labelTxt.length * fSize * 0.58 + sw * 2.0;
          const nearTop   = sy < vbY + vbH * 0.35;
          const gap       = lR * 0.55;
          const lY        = nearTop ? sy + lR + gap : sy - lR - pH - gap;

          return (
            <g key={`ft-${wp.locationId}`}>
              {/* Icon + shadow — counter-rotated so symbol stays upright */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                {/* Ground shadow — static (stays on ground while sphere bobs) */}
                <ellipse cx={sx} cy={sy + lR*0.18} rx={lR*0.58} ry={lR*0.22}
                  fill="rgba(0,0,0,0.42)">
                  <animate attributeName="ry"
                    values={`${lR*0.22};${lR*0.11};${lR*0.22}`}
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>
                  <animate attributeName="opacity"
                    values="0.42;0.18;0.42"
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>
                </ellipse>

                {/* Outer: bob up/down */}
                <g>
                  <animateTransform attributeName="transform" type="translate"
                    values={`0,0; 0,${-lR*0.50}; 0,0`}
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>

                  {/* Inner: 3-D Y-axis spin */}
                  <g className={`lift-spin-${fid}`}>
                    {/* ① Amber base sphere */}
                    <circle cx={sx} cy={sy} r={lR} fill={R.liftBadge}/>
                    {/* ② 3-D gradient overlay */}
                    <circle cx={sx} cy={sy} r={lR} fill={`url(#lift-lg-${fid})`}/>

                    {/* ③ Icon symbol */}
                    {isLift ? (
                      <>
                        {/* Left door */}
                        <rect x={sx - cab*0.64} y={sy - cab*0.52} width={cab*0.52} height={cab*1.05}
                          rx={cab*0.10} fill="white" opacity={0.93}/>
                        {/* Right door */}
                        <rect x={sx + cab*0.12} y={sy - cab*0.52} width={cab*0.52} height={cab*1.05}
                          rx={cab*0.10} fill="white" opacity={0.93}/>
                        {/* Up arrow triangle above doors */}
                        <path d={`M${sx},${sy - cab*0.72} L${sx + cab*0.34},${sy - cab*0.40} L${sx - cab*0.34},${sy - cab*0.40} Z`}
                          fill="white" opacity={0.93}/>
                      </>
                    ) : (
                      <path d={stairsIcon} fill="white" opacity={0.95}/>
                    )}

                    {/* ④ Specular glint */}
                    <ellipse cx={sx - lR*0.28} cy={sy - lR*0.28}
                      rx={lR*0.20} ry={lR*0.13} fill="white" opacity={0.52}
                      transform={`rotate(-30,${sx-lR*0.28},${sy-lR*0.28})`}/>
                  </g>
                </g>
              </g>

              {/* Connector + label — counter-rotated to stay upright */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <line x1={sx} y1={nearTop ? sy + lR : sy - lR}
                      x2={sx} y2={nearTop ? lY : lY + pH}
                  stroke={R.liftBadge} strokeWidth={sw*0.13}
                  strokeDasharray={`${sw*0.4} ${sw*0.25}`}/>
                <g transform={`translate(${sx - pW/2},${lY})`}>
                  <rect x={0} y={0} width={pW} height={pH} rx={pH/2}
                    fill={R.liftBadge} opacity={0.92}/>
                  <text x={pW/2} y={pH/2} textAnchor="middle" dominantBaseline="central"
                    fontSize={fSize} fontWeight="700" fill="white">{labelTxt}</text>
                </g>
              </g>
            </g>
          );
        })}

        {sheet && destPt && !prefersReducedMotion() && (
          <circle key="dest-pulse" cx={destPt[0]} cy={destPt[1]} r={10 * unitsPerPx} fill={SHEET.red} opacity={0.3}>
            <animate attributeName="r" values={`${8 * unitsPerPx};${26 * unitsPerPx};${8 * unitsPerPx}`} dur="2s" repeatCount="indefinite"/>
            <animate attributeName="opacity" values="0.35;0;0.35" dur="2s" repeatCount="indefinite"/>
          </circle>
        )}
        {destination && (() => {
          const [sx, sy] = toSvg(destination.x, destination.y);
          const raw = destination.name;
          const lbl = raw.length > 18 ? raw.slice(0, 16) + '…' : raw;

          // Fixed SVG-unit size (scales with zoom like the floor plan)
          const pinR   = sw * zoom * 0.36;
          const ballCy = sy - pinR * 2.55;
          const holeR  = pinR * 0.36;

          // Label: constant screen size (sw-based) so it's readable at any zoom
          const fSize   = labelLg;
          const pH      = fSize * 1.7;
          const pW      = lbl.length * fSize * 0.58 + sw * 2.0;
          const nearTop = sy < vbY + vbH * 0.35;
          const gap     = pinR * 0.42;
          const lY      = nearTop ? sy + pinR * 0.22 + gap : ballCy - pinR - pH - gap;
          const conn1   = nearTop ? sy + pinR * 0.18 : ballCy - pinR;
          const conn2   = nearTop ? lY : lY + pH;

          // Balloon teardrop + centre hole via evenodd
          const body = [
            `M${sx},${sy}`,
            `C${sx-pinR*0.55},${sy-pinR*0.65} ${sx-pinR},${sy-pinR*1.52} ${sx-pinR},${ballCy}`,
            `A${pinR},${pinR} 0 1,1 ${sx+pinR},${ballCy}`,
            `C${sx+pinR},${sy-pinR*1.52} ${sx+pinR*0.55},${sy-pinR*0.65} ${sx},${sy} Z`,
            `M${sx+holeR},${ballCy}`,
            `A${holeR},${holeR} 0 1,0 ${sx-holeR},${ballCy}`,
            `A${holeR},${holeR} 0 1,0 ${sx+holeR},${ballCy} Z`,
          ].join(' ');

          const bob = pinR * 0.50;

          return (
            <g key="dest">
              {/* Pin + shadow — counter-rotated so teardrop stays upright */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                {/* Ground shadow — pulses with the bob */}
                <ellipse cx={sx} cy={sy + pinR*0.14} rx={pinR*0.52} ry={pinR*0.18}
                  fill="rgba(0,0,0,0.45)">
                  <animate attributeName="ry"
                    values={`${pinR*0.18};${pinR*0.09};${pinR*0.18}`}
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>
                  <animate attributeName="opacity"
                    values="0.45;0.20;0.45"
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>
                </ellipse>

                {/* Outer group — up/down bob via SVG animateTransform */}
                <g>
                  <animateTransform attributeName="transform" type="translate"
                    values={`0,0; 0,${-bob}; 0,0`}
                    dur="2.8s" repeatCount="indefinite"
                    calcMode="spline" keySplines="0.42 0 0.58 1;0.42 0 0.58 1"/>

                  {/* Inner group — Y-axis 3D spin via CSS rotateY */}
                  <g className={`pin-spin-${fid}`}>
                    <path d={body} fill={DEST} fillRule="evenodd"/>
                    <path d={body} fill={`url(#pin-lg-${fid})`} fillRule="evenodd"/>
                    <path d={body} fill={`url(#pin-rg-${fid})`} fillRule="evenodd"/>
                    <circle cx={sx} cy={ballCy} r={holeR}
                      fill="none" stroke="rgba(0,0,0,0.38)" strokeWidth={pinR*0.10}/>
                    <ellipse cx={sx - pinR*0.30} cy={ballCy - pinR*0.38}
                      rx={pinR*0.20} ry={pinR*0.13} fill="white" opacity={0.55}
                      transform={`rotate(-25,${sx-pinR*0.30},${ballCy-pinR*0.38})`}/>
                  </g>
                </g>
              </g>

              {/* Connector + label — counter-rotated to stay upright */}
              <g transform={`rotate(${-rotation}, ${sx}, ${sy})`}>
                <line x1={sx} y1={conn1} x2={sx} y2={conn2}
                  stroke={DEST} strokeWidth={sw*0.14} strokeDasharray={`${sw*0.4} ${sw*0.28}`}/>
                <g transform={`translate(${sx - pW/2},${lY})`}>
                  <rect x={0} y={0} width={pW} height={pH} rx={pH/2} fill={DEST}/>
                  <text x={pW/2} y={pH/2} textAnchor="middle" dominantBaseline="central"
                    fontSize={fSize} fontWeight="700" fill="white">{lbl}</text>
                </g>
              </g>
            </g>
          );
        })()}

        </g>{/* end rotating content group */}
      </svg>
      </div>{/* end perspective tilt wrapper */}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-3 border-t px-4 py-2.5 text-[11px] font-medium"
        style={{ background:P.panelBg, borderColor:P.panelBorder, color:P.panelText }}>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background:YOU, boxShadow:`0 0 8px ${YOU}` }}/> You
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background:DEST, boxShadow:`0 0 8px ${DEST}` }}/> Destination
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1 w-5 rounded-full"
            style={{ background: light ? R.fill : `linear-gradient(90deg, ${P.routeFrom}, ${P.routeTo})` }}/> Your route
        </span>
        {hasGraph && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-1 w-4 rounded-full" style={{ background:NET.walkStroke, opacity:0.6 }}/> Corridors
          </span>
        )}
        {hasFloorChange && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background:R.liftBadge }}/> Floor change
          </span>
        )}
        <span className="ml-auto text-[10px]" style={{ opacity:0.7 }}>
          {light ? '' : `${P.name} · `}Drag · Pinch · Rotate · 3D
        </span>
      </div>
    </div>
  );
}
