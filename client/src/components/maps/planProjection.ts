import { planToLatLng } from '@/lib/geo';
import { MAP_THEME } from '@/lib/mapTheme';
import type { PlanPlacement, PlanPoint } from './PlanOnMap';

/* eslint-disable @typescript-eslint/no-explicit-any */

// Floor plan, route and markers as an HTML layer above the Google map.
//
// On every redraw the plan's four corners are projected to screen pixels
// and the image is warped onto them with a CSS perspective transform, so it
// sits exactly on the ground even when the map is tilted / rotated — and,
// being above the map canvas, Google's 3D buildings can never cover it.

type Pt = { x: number; y: number };

/**
 * Projective transform taking the unit square (0,0) (1,0) (1,1) (0,1) to the
 * quad p0 p1 p2 p3 (Heckbert). Returns [a b c d e f g h]:
 *   x = (a·u + b·v + c) / (g·u + h·v + 1),  y = (d·u + e·v + f) / (g·u + h·v + 1)
 */
export function squareToQuad(p0: Pt, p1: Pt, p2: Pt, p3: Pt): number[] {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let g = 0, h = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const det = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    h = (dx1 * dy3 - dx3 * dy1) / det;
  }
  return [
    p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x,
    p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y,
    g, h,
  ];
}

/** CSS matrix3d warping a W×H element (origin top-left) onto the quad. */
export function quadMatrix3d(w: number, h: number, quad: [Pt, Pt, Pt, Pt]): string {
  const [a, b, c, d, e, f, g, hh] = squareToQuad(...quad) as [number, number, number, number, number, number, number, number];
  // Element pixels → unit square (scale by 1/W, 1/H), then the homography.
  const m = [a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, c, f, 0, 1];
  return `matrix3d(${m.map((v) => +v.toFixed(10)).join(',')})`;
}

export interface ProjectedData {
  plan?: PlanPlacement | null;
  route?: PlanPoint[];
  origin?: PlanPoint | null;
  destination?: PlanPoint | null;
  live?: PlanPoint | null;
  planOpacity?: number;
  /** Hide everything outside the plan's square (visitors see only the plan). */
  cropToPlan?: boolean;
}

/** Colour of the area outside the plan when the map is cropped to it. */
export const CROP_COLOR = '#eef1f5';

const IMG_W = 1000; // nominal element size; the transform does the real sizing

export function createProjectedPlanOverlay(maps: any, map: any, dataRef: { current: ProjectedData }) {
  class ProjectedPlan extends maps.OverlayView {
    root = document.createElement('div');
    img = document.createElement('img');
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    halo = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    dots = document.createElement('div');
    mask = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    maskPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');

    constructor() {
      super();
      Object.assign(this.root.style, { position: 'absolute', left: '0', top: '0', width: '0', height: '0', pointerEvents: 'none' });
      Object.assign(this.img.style, { position: 'absolute', left: '0', top: '0', transformOrigin: '0 0', maxWidth: 'none', userSelect: 'none' });
      this.img.alt = 'Floor plan';
      this.img.draggable = false;
      Object.assign(this.svg.style, { position: 'absolute', left: '0', top: '0', overflow: 'visible' });
      this.svg.setAttribute('width', '1');
      this.svg.setAttribute('height', '1');
      for (const [el, color, width] of [[this.halo, MAP_THEME.route.halo, MAP_THEME.route.width + 4], [this.line, MAP_THEME.route.color, MAP_THEME.route.width]] as const) {
        for (const [k, v] of Object.entries({ fill: 'none', stroke: color, 'stroke-width': String(width), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) {
          el.setAttribute(k, v);
        }
        this.svg.appendChild(el);
      }
      Object.assign(this.dots.style, { position: 'absolute', left: '0', top: '0' });
      Object.assign(this.mask.style, { position: 'absolute', left: '0', top: '0', overflow: 'visible' });
      this.mask.setAttribute('width', '1');
      this.mask.setAttribute('height', '1');
      this.maskPath.setAttribute('fill', CROP_COLOR);
      this.maskPath.setAttribute('fill-rule', 'evenodd');
      this.mask.appendChild(this.maskPath);
      this.root.append(this.img, this.mask, this.svg, this.dots);
      this.setMap(map);
    }

    onAdd() {
      this.getPanes().overlayLayer.appendChild(this.root);
    }

    onRemove() {
      this.root.remove();
    }

    draw() {
      const proj = this.getProjection?.();
      const d = dataRef.current;
      const p = d.plan;
      if (!proj || !p) {
        this.root.style.display = 'none';
        return;
      }
      this.root.style.display = 'block';
      const px = (pt: PlanPoint): Pt => {
        const ll = planToLatLng(p, pt.x, pt.y);
        const v = proj.fromLatLngToDivPixel(new maps.LatLng(ll.lat, ll.lng));
        return { x: v.x, y: v.y };
      };

      const imgH = IMG_W * (p.heightM / p.widthM);
      if (this.img.getAttribute('src') !== p.url) this.img.src = p.url;
      Object.assign(this.img.style, {
        width: `${IMG_W}px`,
        height: `${imgH}px`,
        opacity: String(d.planOpacity ?? MAP_THEME.floorPlan.opacity),
        transform: quadMatrix3d(IMG_W, imgH, [px({ x: 0, y: 0 }), px({ x: 1, y: 0 }), px({ x: 1, y: 1 }), px({ x: 0, y: 1 })]),
      });

      // Cropped: cover everything around the plan (its square is the hole).
      // HTML sits above Google's canvas, so labels and pins are hidden too.
      if (d.cropToPlan) {
        const c = [px({ x: 0, y: 0 }), px({ x: 1, y: 0 }), px({ x: 1, y: 1 }), px({ x: 0, y: 1 })] as const;
        const mx = (c[0].x + c[2].x) / 2, my = (c[0].y + c[2].y) / 2, R = 60000;
        const outer = `M${mx - R},${my - R}H${mx + R}V${my + R}H${mx - R}Z`;
        const hole = `M${c.map((q) => `${q.x},${q.y}`).join('L')}Z`;
        this.maskPath.setAttribute('d', `${outer}${hole}`);
        this.mask.style.display = 'block';
      } else {
        this.mask.style.display = 'none';
      }

      const pts = (d.route ?? []).map(px).map((q) => `${q.x},${q.y}`).join(' ');
      this.halo.setAttribute('points', pts);
      this.line.setAttribute('points', pts);

      this.dots.replaceChildren(
        ...[
          d.origin && dot(px(d.origin), MAP_THEME.markers.origin, 16),
          d.destination && dot(px(d.destination), MAP_THEME.markers.destination, 18),
          d.live && dot(px(d.live), MAP_THEME.markers.live, 16, true),
        ].filter((x): x is HTMLDivElement => Boolean(x)),
      );
    }
  }
  return new ProjectedPlan();
}

function dot(at: Pt, color: string, size: number, pulse = false): HTMLDivElement {
  const el = document.createElement('div');
  Object.assign(el.style, {
    position: 'absolute', left: `${at.x - size / 2}px`, top: `${at.y - size / 2}px`,
    width: `${size}px`, height: `${size}px`, borderRadius: '50%', background: color,
    border: '3px solid #fff', boxShadow: pulse ? `0 0 0 7px ${color}55` : '0 1px 4px rgba(0,0,0,0.5)',
  });
  return el;
}
