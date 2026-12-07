/**
 * GraphCanvas — floor plan annotation editor built on Konva.
 *
 * Design decisions:
 * - Local-first draw state: preview points appear INSTANTLY on click,
 *   independent of API latency. API calls are queued by GraphEditorPage.
 * - Konva Stage handles pan (drag) and zoom (wheel) natively — smooth 60fps.
 * - Corridor drawing: click to add points, live preview line to cursor,
 *   double-click or Escape to finish.
 * - Place mode: ghost circle follows cursor, click opens naming dialog.
 */

import { placeTypeColor } from '@/lib/placeTypes';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Image as KonvaImage, Line, Circle, Group, Text, Rect } from 'react-konva';
import useImage from 'use-image';
import { Minus, Plus } from 'lucide-react';
import type { KonvaEventObject } from 'konva/lib/Node';
import type { Stage as StageType } from 'konva/lib/Stage';
import type { Location, LocationType, NavigationEdge } from '@destinofy/shared';
import type { GraphSelection } from './graphTypes';

export type EditorMode = 'select' | 'place' | 'connect' | 'draw';

// ── Colours ───────────────────────────────────────────────────────────────────

// Dot colours come from lib/placeTypes (one colour per place type).
const NODE_COLOR = placeTypeColor;

const EDGE_COLOR: Record<string, string> = {
  walk: '#6366f1', lift: '#3b82f6', stairs: '#a855f7', ramp: '#f59e0b',
};

// ── Zoom constants ────────────────────────────────────────────────────────────

// MIN_SCALE = 1 means the user can never zoom out past the full-map view —
// the initial fit is both the default and the floor for zoom-out.
const MIN_SCALE     = 1.0;
const MAX_SCALE     = 10;
const WHEEL_STEP    = 1.25;  // per scroll tick
const BTN_STEP      = 1.3;   // per button click

// ── Props ─────────────────────────────────────────────────────────────────────

interface Props {
  imageUrl: string;
  locations: Location[];
  edges: NavigationEdge[];
  selection: GraphSelection;
  onSelect: (s: GraphSelection) => void;
  onMoveLocation: (id: string, x: number, y: number) => void;
  onDeleteEdge: (id: string) => void;
  mode: EditorMode;
  connectFrom?: string | null;
  /** Place mode click. `snappedId` = the existing point the click snapped to. */
  onCanvasClick?: (x: number, y: number, snappedId?: string) => void;
  onNodeClickConnect?: (id: string) => void;
  drawPath?: Array<{ x: number; y: number }>;
  lastDrawId?: string | null;
  onDrawClick?: (x: number, y: number, snappedId?: string) => void;
  onDrawFinish?: () => void;
  /** When provided (fullscreen mode), used to compute a fit-scale so the entire
   *  image is visible at first open and panning is unrestricted from scale 1. */
  viewportHeight?: number;
}

// ── Canvas ────────────────────────────────────────────────────────────────────

const SNAP_PX = 18; // pixel distance for snap-to-node

export function GraphCanvas({
  imageUrl, locations, edges, selection, onSelect,
  onMoveLocation,
  mode, connectFrom, onCanvasClick, onNodeClickConnect,
  lastDrawId, onDrawClick, onDrawFinish,
  viewportHeight,
}: Props) {
  const containerRef  = useRef<HTMLDivElement>(null);
  const stageRef      = useRef<StageType>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  // Actual rendered stage height — may differ from size.h in fullscreen.
  const [stageH, setStageH] = useState(600);

  // Track last-click timestamp for double-click detection
  const lastClickAt = useRef(0);

  // ── Stage dimensions — track container, match image aspect ratio ──────────
  const [img] = useImage(imageUrl, 'anonymous');

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (!w) return;
      const ratio = img ? img.naturalHeight / img.naturalWidth : 0.75;
      setSize({ w, h: Math.round(w * ratio) });
      if (h > 0) setStageH(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [img]);

  // ── Coordinate helpers ────────────────────────────────────────────────────
  // Normalised [0,1] ↔ stage pixels (before zoom/pan transform).

  const toStage  = useCallback((nx: number, ny: number) => ({
    x: nx * size.w,
    y: ny * size.h,
  }), [size]);

  // ── Effective minimum scale ───────────────────────────────────────────────
  // In fullscreen the container is smaller than the full image (stageH < size.h).
  // Scale to fit so the whole floor plan is visible from first open.
  // In normal mode stageH ≈ size.h → ratio ≈ 1 → falls back to MIN_SCALE.
  const effectiveMinScale = useMemo(() => {
    if (stageH > 0 && size.h > 0 && stageH < size.h) {
      return Math.max(0.2, stageH / size.h);
    }
    return MIN_SCALE;
  }, [stageH, size.h]);

  // ── Fit view on first image load ──────────────────────────────────────────
  // In fullscreen: open at 3 zoom-button steps above the fit-to-screen scale so
  // the floor plan is comfortably readable from the start. In normal mode: 1:1.
  // The minimum zoom-out floor always stays at effectiveMinScale.
  useEffect(() => {
    if (!img || !stageRef.current) return;
    // Apply 3-click initial zoom whenever the canvas is smaller than the full
    // image (both fixed-height normal mode and fullscreen).
    const scale = effectiveMinScale < MIN_SCALE
      ? Math.min(MAX_SCALE, effectiveMinScale * Math.pow(BTN_STEP, 3))
      : effectiveMinScale;
    const imgW = size.w * scale;
    const sw   = size.w;
    // Centre horizontally if the image is narrower than the stage (portrait maps).
    const x = imgW < sw ? (sw - imgW) / 2 : 0;
    stageRef.current.scale({ x: scale, y: scale });
    stageRef.current.position({ x, y: 0 });
    stageRef.current.batchDraw();
  }, [img, effectiveMinScale, size.w]);

  // ── Pan clamping — keeps the image within the visible canvas ─────────────
  // When zoomed in (image > canvas): image always covers the visible viewport.
  // When zoomed out: image stays roughly centred.
  // For Y-axis we use viewportHeight (the actual visible height) instead of
  // size.h (the full stage height) so that at scale=1 the user can drag down
  // to see parts of the image that extend below the visible area.
  const clampPosition = useCallback((pos: { x: number; y: number }, scale: number) => {
    const imgW = size.w * scale;
    const imgH = size.h * scale;
    const sw = size.w;
    const sh = stageH;

    let x: number;
    let y: number;

    if (imgW >= sw) {
      x = Math.min(0, Math.max(sw - imgW, pos.x));
    } else {
      const cx = (sw - imgW) / 2;
      x = Math.max(cx - 30, Math.min(cx + 30, pos.x));
    }

    if (imgH >= sh) {
      y = Math.min(0, Math.max(sh - imgH, pos.y));
    } else {
      const cy = (sh - imgH) / 2;
      y = Math.max(cy - 30, Math.min(cy + 30, pos.y));
    }

    return { x, y };
  }, [size, stageH]);

  // ── Snap to nearby node ───────────────────────────────────────────────────

  const findSnap = useCallback((localX: number, localY: number) => {
    const scale = stageRef.current?.scaleX() ?? 1;
    const threshold = SNAP_PX / scale;
    let best: Location | null = null;
    let bestDist = threshold;
    for (const loc of locations) {
      const sx = loc.x * size.w;
      const sy = loc.y * size.h;
      const d  = Math.hypot(sx - localX, sy - localY);
      if (d < bestDist) { bestDist = d; best = loc; }
    }
    return best;
  }, [locations, size]);

  // ── Local preview state (instant visual feedback during draw) ────────────
  // These points show immediately on click — no API wait.

  const [previewPts, setPreviewPts] = useState<Array<{ x: number; y: number }>>([]);
  const [cursor, setCursor]         = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (mode !== 'draw') {
      setPreviewPts([]);
      setCursor(null);
    }
  }, [mode]);

  // When the server confirms the last draw node has been saved, keep preview
  // in sync. When the parent resets lastDrawId to null (finish), clear.
  useEffect(() => {
    if (!lastDrawId) setPreviewPts([]);
  }, [lastDrawId]);

  // ── Wheel zoom (zoom toward cursor) ───────────────────────────────────────

  const onWheel = useCallback((e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage  = stageRef.current;
    if (!stage) return;
    const oldScale = stage.scaleX();
    const pointer  = stage.getPointerPosition()!;
    const origin   = stage.position();
    const mouseAt  = { x: (pointer.x - origin.x) / oldScale, y: (pointer.y - origin.y) / oldScale };
    const dir      = e.evt.deltaY < 0 ? 1 : -1;
    const newScale = Math.max(effectiveMinScale, Math.min(MAX_SCALE, oldScale * (dir > 0 ? WHEEL_STEP : 1 / WHEEL_STEP)));
    const newPos   = {
      x: pointer.x - mouseAt.x * newScale,
      y: pointer.y - mouseAt.y * newScale,
    };
    stage.scale({ x: newScale, y: newScale });
    stage.position(clampPosition(newPos, newScale));
    stage.batchDraw();
  }, [clampPosition, effectiveMinScale]);

  // ── Drag pan boundary — called continuously while the stage is dragged ────
  const dragBoundFunc = useCallback((pos: { x: number; y: number }) => {
    const stage = stageRef.current;
    if (!stage) return pos;
    return clampPosition(pos, stage.scaleX());
  }, [clampPosition]);

  // ── Zoom button helpers ───────────────────────────────────────────────────

  const zoomStage = useCallback((dir: 1 | -1) => {
    const stage = stageRef.current;
    if (!stage) return;
    const oldScale = stage.scaleX();
    const newScale = Math.max(effectiveMinScale, Math.min(MAX_SCALE, oldScale * (dir > 0 ? BTN_STEP : 1 / BTN_STEP)));
    // Zoom toward canvas centre
    const cx = stage.width() / 2;
    const cy = stage.height() / 2;
    const origin  = stage.position();
    const ptAtCtr = { x: (cx - origin.x) / oldScale, y: (cy - origin.y) / oldScale };
    const newPos  = { x: cx - ptAtCtr.x * newScale, y: cy - ptAtCtr.y * newScale };
    stage.scale({ x: newScale, y: newScale });
    stage.position(clampPosition(newPos, newScale));
    stage.batchDraw();
  }, [clampPosition, effectiveMinScale]);

  const fitView = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.scale({ x: effectiveMinScale, y: effectiveMinScale });
    stage.position({ x: 0, y: 0 });
    stage.batchDraw();
  }, [effectiveMinScale]);

  // ── Mouse move — cursor preview & snap indicator ──────────────────────────

  const onMouseMove = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || mode === 'select') return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    const sc  = stage.scaleX();
    const org = stage.position();
    const lx  = (ptr.x - org.x) / sc;
    const ly  = (ptr.y - org.y) / sc;
    const snap = (mode === 'draw' || mode === 'connect') ? findSnap(lx, ly) : null;
    setCursor(snap ? { x: snap.x * size.w, y: snap.y * size.h } : { x: lx, y: ly });
  }, [mode, findSnap, size]);

  const onMouseLeave = useCallback(() => setCursor(null), []);

  // ── Stage (background) click ──────────────────────────────────────────────

  const onStageClick = useCallback((e: KonvaEventObject<MouseEvent>) => {
    // Only handle clicks directly on stage/image, not on nodes
    if (e.target !== e.target.getStage() && e.target.name() !== 'bg') return;

    const stage = stageRef.current;
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    const sc  = stage.scaleX();
    const org = stage.position();
    const lx  = (ptr.x - org.x) / sc;
    const ly  = (ptr.y - org.y) / sc;
    const snap = findSnap(lx, ly);
    const nx = snap ? snap.x : lx / size.w;
    const ny = snap ? snap.y : ly / size.h;

    if (mode === 'draw') {
      // Double-click detection
      const now = Date.now();
      if (now - lastClickAt.current < 300) {
        onDrawFinish?.();
        setPreviewPts([]);
        lastClickAt.current = 0;
        return;
      }
      lastClickAt.current = now;

      // Immediate visual feedback — add point locally before API responds
      setPreviewPts(pts => [...pts, { x: nx * size.w, y: ny * size.h }]);
      onDrawClick?.(nx, ny, snap?.id);
      return;
    }

    if (mode === 'place') {
      onCanvasClick?.(nx, ny, snap?.id);
      return;
    }

    onSelect(null);
  }, [mode, size, findSnap, onDrawClick, onDrawFinish, onCanvasClick, onSelect]);

  // ── Node click ────────────────────────────────────────────────────────────

  const onNodeClick = useCallback((loc: Location, e: KonvaEventObject<MouseEvent>) => {
    e.cancelBubble = true;

    if (mode === 'connect') { onNodeClickConnect?.(loc.id); return; }

    if (mode === 'draw') {
      // Double-click on existing node = finish
      const now = Date.now();
      if (now - lastClickAt.current < 300) {
        onDrawFinish?.();
        setPreviewPts([]);
        lastClickAt.current = 0;
        return;
      }
      lastClickAt.current = now;
      setPreviewPts(pts => [...pts, { x: loc.x * size.w, y: loc.y * size.h }]);
      onDrawClick?.(loc.x, loc.y, loc.id);
      return;
    }

    if (mode === 'place') {
      // Clicking right on a point names / links that point (see GraphEditorPage).
      onCanvasClick?.(loc.x, loc.y, loc.id);
      return;
    }

    if (mode === 'select') {
      onSelect({ kind: 'location', id: loc.id });
    }
  }, [mode, size, onNodeClickConnect, onDrawClick, onDrawFinish, onSelect, onCanvasClick]);

  // ── Node drag ─────────────────────────────────────────────────────────────

  const onNodeDragEnd = useCallback((loc: Location, e: KonvaEventObject<MouseEvent>) => {
    const node = e.target;
    const nx   = Math.max(0, Math.min(1, node.x() / size.w));
    const ny   = Math.max(0, Math.min(1, node.y() / size.h));
    onMoveLocation(loc.id, nx, ny);
  }, [size, onMoveLocation]);

  // ── Edge click ────────────────────────────────────────────────────────────

  const onEdgeClick = useCallback((edgeId: string, e: KonvaEventObject<MouseEvent>) => {
    e.cancelBubble = true;
    if (mode === 'select') onSelect({ kind: 'edge', id: edgeId });
  }, [mode, onSelect]);

  // ── Escape to finish draw ─────────────────────────────────────────────────

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mode === 'draw') {
        onDrawFinish?.();
        setPreviewPts([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, onDrawFinish]);

  // ── Cursor style ──────────────────────────────────────────────────────────

  const cursorCSS =
    mode === 'draw'    ? 'crosshair' :
    mode === 'place'   ? 'cell'      :
    mode === 'connect' ? 'pointer'   : 'default';

  // ── Render ────────────────────────────────────────────────────────────────

  const isJunc = (t: LocationType) => t === 'Junction';

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-xl border bg-white select-none"
      style={{ height: viewportHeight ? '100%' : `min(${size.h || 500}px, clamp(400px, 60vh, 720px))`, minHeight: 400, cursor: cursorCSS }}
    >
      <Stage
        ref={stageRef}
        width={size.w}
        height={stageH}
        draggable={mode === 'select'}
        dragBoundFunc={dragBoundFunc}
        onWheel={onWheel}
        onClick={onStageClick}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
      >
        {/* ── Layer 1: Floor plan background ── */}
        <Layer>
          {img && (
            <KonvaImage
              name="bg"
              image={img}
              x={0} y={0}
              width={size.w}
              height={size.h}
              listening={true}
            />
          )}
        </Layer>

        {/* ── Layer 2: Saved corridor edges ── */}
        <Layer>
          {edges.map((edge) => {
            const from = locations.find(l => l.id === edge.fromLocationId);
            const to   = locations.find(l => l.id === edge.toLocationId);
            if (!from || !to) return null;
            const selected = selection?.kind === 'edge' && selection.id === edge.id;
            const color = EDGE_COLOR[edge.type] ?? EDGE_COLOR.walk;
            return (
              <Line
                key={edge.id}
                points={[from.x * size.w, from.y * size.h, to.x * size.w, to.y * size.h]}
                stroke={selected ? '#fff' : color}
                strokeWidth={selected ? 5 : 3}
                shadowColor={selected ? color : undefined}
                shadowBlur={selected ? 8 : 0}
                dash={edge.type !== 'walk' ? [10, 5] : undefined}
                hitStrokeWidth={20}
                onClick={(e) => onEdgeClick(edge.id, e)}
                listening={mode === 'select'}
              />
            );
          })}
        </Layer>

        {/* ── Layer 3: Local preview path (instant feedback while drawing) ── */}
        <Layer>
          {mode === 'draw' && previewPts.length > 0 && (
            <>
              {/* Committed segments */}
              {previewPts.length > 1 && (
                <Line
                  points={previewPts.flatMap(p => [p.x, p.y])}
                  stroke="#f59e0b"
                  strokeWidth={3}
                  dash={[8, 4]}
                  opacity={0.85}
                  listening={false}
                />
              )}
              {/* Live preview to cursor */}
              {cursor && previewPts.length > 0 && (
                <Line
                  points={[previewPts[previewPts.length - 1]!.x, previewPts[previewPts.length - 1]!.y, cursor.x, cursor.y]}
                  stroke="#f59e0b"
                  strokeWidth={2}
                  dash={[6, 4]}
                  opacity={0.6}
                  listening={false}
                />
              )}
              {/* Preview dots */}
              {previewPts.map((p, i) => (
                <Circle
                  key={i}
                  x={p.x} y={p.y}
                  radius={5}
                  fill="#f59e0b"
                  stroke="#fff"
                  strokeWidth={1.5}
                  listening={false}
                />
              ))}
            </>
          )}

          {/* Ghost cursor circle */}
          {cursor && mode !== 'select' && (
            <Circle
              x={cursor.x} y={cursor.y}
              radius={mode === 'draw' ? 7 : 9}
              fill={mode === 'place' ? '#6366f1' : '#f59e0b'}
              opacity={0.45}
              stroke={mode === 'place' ? '#6366f1' : '#f59e0b'}
              strokeWidth={2}
              dash={[4, 3]}
              listening={false}
            />
          )}
        </Layer>

        {/* ── Layer 4: Location nodes ── */}
        <Layer>
          {locations.map((loc) => {
            const { x: sx, y: sy } = toStage(loc.x, loc.y);
            const selected   = selection?.kind === 'location' && selection.id === loc.id;
            const isConnect  = connectFrom === loc.id;
            const color      = NODE_COLOR(loc.type);
            const junc       = isJunc(loc.type);
            const radius     = junc ? 5 : 9;

            return (
              <Group
                key={loc.id}
                x={sx} y={sy}
                draggable={mode === 'select'}
                onClick={(e) => onNodeClick(loc, e)}
                onDragEnd={(e) => onNodeDragEnd(loc, e)}
              >
                {/* Selection / connect-from ring */}
                {(selected || isConnect) && (
                  <Circle
                    radius={radius + 7}
                    fill="transparent"
                    stroke={isConnect ? '#f59e0b' : '#fff'}
                    strokeWidth={2.5}
                    opacity={0.8}
                  />
                )}

                {/* Main dot */}
                <Circle
                  radius={radius}
                  fill={color}
                  stroke="rgba(255,255,255,0.7)"
                  strokeWidth={junc ? 1 : 2}
                  shadowColor={color}
                  shadowBlur={selected ? 10 : 3}
                  shadowOpacity={0.5}
                />

                {/* Inner white dot for non-junctions */}
                {!junc && (
                  <Circle radius={3.5} fill="rgba(255,255,255,0.8)" />
                )}

                {/* Label only when selected */}
                {selected && loc.name && (
                  <>
                    <Rect
                      x={-loc.name.length * 3.2 - 4}
                      y={radius + 4}
                      width={loc.name.length * 6.4 + 8}
                      height={15}
                      cornerRadius={3}
                      fill={color}
                      shadowColor="#000"
                      shadowBlur={4}
                      shadowOpacity={0.25}
                    />
                    <Text
                      text={loc.name}
                      x={-loc.name.length * 3.2 - 4}
                      y={radius + 5}
                      width={loc.name.length * 6.4 + 8}
                      align="center"
                      fontSize={9}
                      fontStyle="600"
                      fill="#fff"
                      listening={false}
                    />
                  </>
                )}
              </Group>
            );
          })}
        </Layer>
      </Stage>

      {/* Draw-mode status bar */}
      {mode === 'draw' && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-amber-500/90 px-3 py-1.5 text-center text-xs font-medium text-white backdrop-blur-sm">
          {previewPts.length === 0
            ? 'Click to start drawing a corridor'
            : `${previewPts.length} point${previewPts.length > 1 ? 's' : ''} — keep clicking · Double-click or Esc to finish`}
        </div>
      )}

      {/* Place-mode status bar */}
      {mode === 'place' && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-primary/80 px-3 py-1.5 text-center text-xs font-medium text-white backdrop-blur-sm">
          Click anywhere on the floor plan to place a node
        </div>
      )}

      {/* Zoom controls — top-right, horizontal */}
      <div className="absolute right-2 top-2 z-10 flex flex-row overflow-hidden rounded-lg border border-white/20 bg-black/45 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => zoomStage(-1)}
          title="Zoom out"
          className="flex h-8 w-8 items-center justify-center text-white/90 transition-colors hover:bg-white/15 active:bg-white/25"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <div className="w-px bg-white/20" />
        <button
          type="button"
          onClick={fitView}
          title="Reset to full map view"
          className="flex h-8 w-10 items-center justify-center text-[10px] font-semibold text-white/80 transition-colors hover:bg-white/15 active:bg-white/25"
        >
          1:1
        </button>
        <div className="w-px bg-white/20" />
        <button
          type="button"
          onClick={() => zoomStage(1)}
          title="Zoom in"
          className="flex h-8 w-8 items-center justify-center text-white/90 transition-colors hover:bg-white/15 active:bg-white/25"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Pan hint — top-left, unobtrusive */}
      <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/40 px-2 py-1 text-[10px] text-white/70 backdrop-blur-sm">
        Select mode to pan
      </div>
    </div>
  );
}
