export interface RawPosition {
  x: number;
  y: number;
  floor: number;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TransformedPosition {
  rawX: number;
  rawY: number;
  mapX: number;
  mapY: number;
  svgX: number;
  svgY: number;
  floor: number;
  isValid: boolean;
  snappedToCorridor: boolean;
  distanceFromRouteMeters: number;
  nearestNodeId?: string;
}

let lastValidPosition: TransformedPosition | null = null;

export class CoordinateTransformer {
  /**
   * Clamps a value between min and max bounds.
   */
  static clamp(val: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, val));
  }

  /**
   * Transforms raw localization output through 5-stage pipeline:
   * Raw Output -> Clamped Map Coords -> Graph Corridor Snap -> SVG Coords -> Render
   */
  static transform(
    raw: RawPosition | null,
    bounds: MapBounds = { minX: 0, maxX: 50, minY: 0, maxY: 50 },
    routeWaypoints: Array<{ x: number; y: number; floor: number; locationId?: string }> | null = null
  ): TransformedPosition {
    if (!raw || isNaN(raw.x) || isNaN(raw.y)) {
      if (lastValidPosition) return lastValidPosition;
      return {
        rawX: 25.0,
        rawY: 25.0,
        mapX: 25.0,
        mapY: 25.0,
        svgX: 0.5,
        svgY: 0.5,
        floor: 0,
        isValid: true,
        snappedToCorridor: false,
        distanceFromRouteMeters: 0,
      };
    }

    // Stage 1: Boundary Clamping
    const clampedX = this.clamp(raw.x, bounds.minX, bounds.maxX);
    const clampedY = this.clamp(raw.y, bounds.minY, bounds.maxY);

    let finalMapX = clampedX;
    let finalMapY = clampedY;
    let snapped = false;
    let distFromRoute = 0;
    let nearestNodeId: string | undefined = undefined;

    // Stage 2 & 3: Corridor Graph Projection
    if (routeWaypoints && routeWaypoints.length >= 2) {
      let minDistSq = Infinity;
      let bestProjX = clampedX;
      let bestProjY = clampedY;

      for (let i = 0; i < routeWaypoints.length - 1; i++) {
        const p1 = routeWaypoints[i]!;
        const p2 = routeWaypoints[i + 1]!;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const l2 = dx * dx + dy * dy;

        let t = 0;
        if (l2 > 0) {
          t = this.clamp(((clampedX - p1.x) * dx + (clampedY - p1.y) * dy) / l2, 0, 1);
        }

        const qx = p1.x + t * dx;
        const qy = p1.y + t * dy;
        const distSq = (clampedX - qx) ** 2 + (clampedY - qy) ** 2;

        if (distSq < minDistSq) {
          minDistSq = distSq;
          bestProjX = qx;
          bestProjY = qy;
          nearestNodeId = p1.locationId || p2.locationId;
        }
      }

      distFromRoute = Math.sqrt(minDistSq);

      // If position is > 2.5m away from corridor, snap to corridor centerline!
      if (distFromRoute > 2.5) {
        finalMapX = bestProjX;
        finalMapY = bestProjY;
        snapped = true;
      }
    }

    // Stage 4: Convert Map Coordinates to Normalized SVG Coordinates [0.0 - 1.0]
    const w = bounds.maxX - bounds.minX || 50;
    const h = bounds.maxY - bounds.minY || 50;
    const svgX = this.clamp(finalMapX / w, 0, 1);
    const svgY = this.clamp((h - finalMapY) / h, 0, 1);

    const result: TransformedPosition = {
      rawX: raw.x,
      rawY: raw.y,
      mapX: finalMapX,
      mapY: finalMapY,
      svgX,
      svgY,
      floor: raw.floor,
      isValid: true,
      snappedToCorridor: snapped,
      distanceFromRouteMeters: Math.round(distFromRoute * 100) / 100,
      nearestNodeId,
    };

    lastValidPosition = result;
    return result;
  }

  static getLastValidPosition(): TransformedPosition | null {
    return lastValidPosition;
  }

  static clearCache(): void {
    lastValidPosition = null;
  }
}
