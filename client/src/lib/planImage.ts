import { useEffect, useState } from 'react';

// Floor plans are drawings on white paper. On the outdoor map the paper hid
// the campus around the building, so the paper outside the building is made
// see-through; inside it the drawing sits on a solid floor with bold lines
// and an outline, so it stays readable over the map.

const MAX_SIDE = 2400; // keeps the canvas (and memory) bounded for huge scans
const TARGET_SIDE = 2000; // small scans are upscaled to about this
const cache = new Map<string, Promise<ProcessedPlan>>();

/**
 * Splits a pixel of the drawing into line colour + coverage: the colour it
 * would have without the white paper behind it. With alpha = ink (see
 * paperInk) this layer over white reproduces the original pixel exactly.
 * In place on RGBA data at i.
 */
export function unblendFromWhite(d: Uint8ClampedArray, i: number): void {
  const ink = 255 - Math.min(d[i]!, d[i + 1]!, d[i + 2]!);
  if (ink <= 0) return;
  const k = 255 / ink;
  for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.round(255 - (255 - d[i + c]!) * k));
}

/** How much ink a pixel holds (0 = white paper, 255 = full colour) — the exact alpha that reproduces it over white. */
export function paperInk(r: number, g: number, b: number, a: number): number {
  return Math.min(a, 255 - Math.min(r, g, b));
}

/** Alpha for a pixel: white paper → 0, lines (dark or coloured) → opaque. */
export function inkAlpha(r: number, g: number, b: number, a: number): number {
  const ink = 255 - Math.min(r, g, b);
  return Math.min(a, Math.round(Math.min(255, ink * 2.4)));
}

/**
 * Keeps only the building drawing: the biggest connected piece of ink plus
 * anything within a short gap of it (room names, furniture). Drops the sheet
 * border and far-off title text. `alpha` is changed in place; returns false
 * (untouched) when the sheet doesn't look like one main drawing.
 */
export function keepMainDrawing(alpha: Uint8ClampedArray | Uint8Array, w: number, h: number): boolean {
  const n = w * h;
  const label = new Int32Array(n).fill(-1);
  const counts: number[] = [];
  const boxes: Array<[number, number, number, number]> = [];
  const stack = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (alpha[start]! < 40 || label[start] !== -1) continue;
    const id = counts.length;
    let top = 0, count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[top++] = start;
    label[start] = id;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % w, y = (i - x) / w;
      count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (alpha[j]! >= 40 && label[j] === -1) { label[j] = id; stack[top++] = j; }
        }
      }
    }
    counts.push(count);
    boxes.push([x0, y0, x1, y1]);
  }
  if (counts.length < 2) return false;
  const isFrame = (k: number) => {
    const [x0, y0, x1, y1] = boxes[k]!;
    return x1 - x0 > w * 0.85 && y1 - y0 > h * 0.85 && counts[k]! < (x1 - x0 + y1 - y0) * 12;
  };
  let main = -1;
  for (let k = 0; k < counts.length; k++) if (!isFrame(k) && (main < 0 || counts[k]! > counts[main]!)) main = k;
  const total = counts.reduce((a, b) => a + b, 0);
  if (main < 0 || counts[main]! < total * 0.3) return false;

  // Cells near the main drawing (grid of ~1.2% of the sheet, grown by one cell).
  const cell = Math.max(3, Math.round(Math.max(w, h) * 0.012));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const near = new Uint8Array(gw * gh);
  for (let i = 0; i < n; i++) {
    if (label[i] !== main) continue;
    const x = i % w, y = (i - x) / w;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const gx = cx + dx, gy = cy + dy;
      if (gx >= 0 && gy >= 0 && gx < gw && gy < gh) near[gy * gw + gx] = 1;
    }
  }
  const keep = new Uint8Array(counts.length);
  keep[main] = 1;
  for (let i = 0; i < n; i++) {
    const id = label[i]!;
    if (id < 0 || keep[id] || isFrame(id)) continue;
    const x = i % w, y = (i - x) / w;
    if (near[Math.floor(y / cell) * gw + Math.floor(x / cell)]) keep[id] = 1;
  }
  for (let i = 0; i < n; i++) {
    const id = label[i]!;
    if (id >= 0) {
      if (!keep[id]) alpha[i] = 0;
    } else if (alpha[i]! > 0) {
      // Faint anti-aliased edges: keep only those beside the drawing.
      const x = i % w, y = (i - x) / w;
      if (!near[Math.floor(y / cell) * gw + Math.floor(x / cell)]) alpha[i] = 0;
    }
  }
  return true;
}

/**
 * Outer outline of the drawn building, as plan fractions (x right, y down):
 * ink on a coarse grid, closed up, filled, and its boundary traced and
 * simplified. Null when nothing sensible is found.
 */
export function footprintOutline(alpha: Uint8ClampedArray | Uint8Array, w: number, h: number): Array<[number, number]> | null {
  const cell = Math.max(2, Math.round(Math.max(w, h) / 220));
  const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2; // 1-cell empty border
  const ink = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (alpha[y * w + x]! > 60) ink[(Math.floor(y / cell) + 1) * gw + Math.floor(x / cell) + 1] = 1;
  }
  // Close small gaps (doorways) so the fill can't leak into rooms.
  const solid = new Uint8Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) {
    if (!ink[y * gw + x]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) solid[(y + dy) * gw + x + dx] = 1;
  }
  const outside = new Uint8Array(gw * gh);
  const stack = [0];
  outside[0] = 1;
  while (stack.length) {
    const i = stack.pop()!, x = i % gw, y = (i - x) / gw;
    for (const j of [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1]) {
      if (j >= 0 && !outside[j] && !solid[j]) { outside[j] = 1; stack.push(j); }
    }
  }
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < gw && y < gh && !outside[y * gw + x];

  // Boundary edges, inside on the left; chained into loops.
  const next = new Map<number, number[]>();
  const key = (x: number, y: number) => y * (gw + 1) + x;
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const k = key(ax, ay);
    (next.get(k) ?? next.set(k, []).get(k)!).push(key(bx, by));
  };
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (!inside(x, y)) continue;
    if (!inside(x, y - 1)) add(x + 1, y, x, y);
    if (!inside(x - 1, y)) add(x, y, x, y + 1);
    if (!inside(x, y + 1)) add(x, y + 1, x + 1, y + 1);
    if (!inside(x + 1, y)) add(x + 1, y + 1, x + 1, y);
  }
  let best: number[] = [];
  for (const start of [...next.keys()]) {
    if (!next.get(start)?.length) continue;
    const loop = [start];
    let cur = next.get(start)!.pop()!;
    while (cur !== start) {
      loop.push(cur);
      const outs = next.get(cur);
      if (!outs?.length) break;
      cur = outs.pop()!;
    }
    if (loop.length > best.length) best = loop;
  }
  if (best.length < 8) return null;
  const pts = best.map((k) => [k % (gw + 1), Math.floor(k / (gw + 1))] as [number, number]);
  const simple = simplify(pts, 1.5);
  if (simple.length < 3) return null;
  return simple.map(([x, y]) => [Math.min(1, Math.max(0, ((x - 1) * cell) / w)), Math.min(1, Math.max(0, ((y - 1) * cell) / h))]);
}

// Douglas–Peucker on a closed ring.
function simplify(ring: Array<[number, number]>, tol: number): Array<[number, number]> {
  const dp = (pts: Array<[number, number]>): Array<[number, number]> => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0]!, [bx, by] = pts[pts.length - 1]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let far = 0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i]!;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > far) [far, at] = [d, i];
    }
    if (far <= tol) return [pts[0]!, pts[pts.length - 1]!];
    return [...dp(pts.slice(0, at + 1)).slice(0, -1), ...dp(pts.slice(at))];
  };
  const half = Math.floor(ring.length / 2);
  return [...dp([...ring.slice(0, half + 1)]).slice(0, -1), ...dp([...ring.slice(half), ring[0]!]).slice(0, -1)];
}

export interface ProcessedPlan {
  /** Plan image to draw (paperless object URL, or the original). */
  url: string;
  /** Outer outline of the drawn building in plan fractions, when found. */
  outline: Array<[number, number]> | null;
}

export interface PlanLook {
  /** Floor colour inside the building outline ("" = see-through). */
  floorFill: string;
  floorOpacity: number;
  /** Building outline colour ("" = none). */
  outlineColor: string;
}

/**
 * The plan for the outdoor map: paper see-through, sheet border and title
 * text removed, drawn at a higher resolution with thicker lines, on a solid
 * floor inside the building outline so it reads clearly over the map. Falls
 * back to the original URL if it can't be processed (PDF, CORS…).
 */
export function paperlessPlan(url: string, look: PlanLook): Promise<ProcessedPlan> {
  const cacheKey = JSON.stringify([url, look]);
  let p = cache.get(cacheKey);
  if (!p) {
    p = new Promise<ProcessedPlan>((resolve) => {
      const original = { url, outline: null };
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          // Small scans are upscaled (smoothly) so lines stay crisp when the map zooms in.
          const side = Math.max(img.naturalWidth, img.naturalHeight);
          const k = Math.min(MAX_SIDE, Math.max(side, TARGET_SIDE)) / side;
          const w = Math.max(1, Math.round(img.naturalWidth * k));
          const h = Math.max(1, Math.round(img.naturalHeight * k));
          const lines = document.createElement('canvas');
          lines.width = w;
          lines.height = h;
          const lctx = lines.getContext('2d', { willReadFrequently: true })!;
          lctx.imageSmoothingQuality = 'high';
          lctx.drawImage(img, 0, 0, w, h);
          const px = lctx.getImageData(0, 0, w, h);
          const d = px.data;
          const alpha = new Uint8ClampedArray(w * h);
          for (let i = 0, j = 0; i < d.length; i += 4, j++) {
            // Exact: same line widths and colours as the drawing, paper removed.
            alpha[j] = paperInk(d[i]!, d[i + 1]!, d[i + 2]!, d[i + 3]!);
            unblendFromWhite(d, i);
          }
          keepMainDrawing(alpha, w, h);
          const outline = footprintOutline(alpha, w, h);
          for (let i = 0, j = 0; i < d.length; i += 4, j++) d[i + 3] = alpha[j]!;
          lctx.putImageData(px, 0, 0);

          const out = document.createElement('canvas');
          out.width = w;
          out.height = h;
          const ctx = out.getContext('2d')!;
          const ring = () => {
            ctx.beginPath();
            outline!.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
            ctx.closePath();
          };
          if (outline && look.floorFill) {
            ring();
            ctx.globalAlpha = look.floorOpacity;
            ctx.fillStyle = look.floorFill;
            ctx.fill();
            ctx.globalAlpha = 1;
          }
          // Drawn twice in place: faint lines read stronger, but no line gets
          // wider or moves, so the drawing stays true to the original.
          ctx.drawImage(lines, 0, 0);
          ctx.drawImage(lines, 0, 0);
          if (outline && look.outlineColor) {
            ring();
            ctx.lineJoin = 'round';
            ctx.lineWidth = Math.max(2, Math.round(Math.max(w, h) / 320));
            ctx.strokeStyle = look.outlineColor;
            ctx.stroke();
          }
          out.toBlob((blob) => resolve(blob ? { url: URL.createObjectURL(blob), outline } : { url, outline }), 'image/png');
        } catch {
          resolve(original);
        }
      };
      img.onerror = () => resolve(original);
      img.src = url;
    });
    cache.set(cacheKey, p);
  }
  return p;
}

/** The plan to draw: paperless with its outline once processed (the original until then, or when off). */
export function usePaperlessPlan(url: string | undefined, enabled: boolean, look: PlanLook): ProcessedPlan | null {
  const [out, setOut] = useState<{ from?: string; plan?: ProcessedPlan }>({});
  useEffect(() => {
    if (!url || !enabled) return;
    let live = true;
    void paperlessPlan(url, look).then((plan) => live && setOut({ from: url, plan }));
    return () => { live = false; };
  }, [url, enabled, look.floorFill, look.floorOpacity, look.outlineColor]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!url) return null;
  return enabled && out.from === url && out.plan ? out.plan : { url, outline: null };
}
