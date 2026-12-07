// Shared geometry for live tracking.
//
// Coordinate convention used everywhere in tracking (and by SchematicMap):
//   x, y are FRACTIONS of the whole floor-plan image, origin top-left,
//   x to the right, y DOWN. Metres only appear when multiplying by the
//   plan's real-world size (FloorScale). Never store metres as a position.
//
// Bearings are degrees clockwise from "up on the plan" (0 = up, 90 = right).

export interface FloorScale {
  /** Real-world width of the WHOLE plan image in metres. */
  widthM: number;
  /** Real-world height of the WHOLE plan image in metres. */
  heightM: number;
}

export const DEFAULT_PLAN_WIDTH_M = 50;

/** Real scale when the admin set one; otherwise a 50 m-wide guess that keeps the image's aspect ratio. */
export function resolveScale(
  widthM: number | undefined,
  heightM: number | undefined,
  imageAspect: number | null, // image height / width, from the loaded plan image
): FloorScale & { isReal: boolean } {
  if (widthM && heightM) return { widthM, heightM, isReal: true };
  if (widthM) return { widthM, heightM: widthM * (imageAspect ?? 1), isReal: true };
  if (heightM) return { widthM: heightM / (imageAspect ?? 1), heightM, isReal: true };
  const w = DEFAULT_PLAN_WIDTH_M;
  return { widthM: w, heightM: w * (imageAspect ?? 1), isReal: false };
}

export function toMetres(x: number, y: number, s: FloorScale): [number, number] {
  return [x * s.widthM, y * s.heightM];
}

export function toFraction(xm: number, ym: number, s: FloorScale): [number, number] {
  return [xm / s.widthM, ym / s.heightM];
}

/** Bearing of the vector (dx, dy) in plan space (y down), degrees clockwise from up. */
export function bearingOf(dx: number, dy: number): number {
  return normDeg((Math.atan2(dx, -dy) * 180) / Math.PI);
}

export function normDeg(d: number): number {
  return ((d % 360) + 360) % 360;
}

/** Signed smallest difference a − b in (−180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = normDeg(a - b);
  if (d > 180) d -= 360;
  return d;
}

/** Mean of angles in degrees, robust to the 0/360 wrap. */
export function circularMean(angles: number[]): number {
  let sx = 0;
  let sy = 0;
  for (const a of angles) {
    const r = (a * Math.PI) / 180;
    sx += Math.cos(r);
    sy += Math.sin(r);
  }
  return normDeg((Math.atan2(sy, sx) * 180) / Math.PI);
}
