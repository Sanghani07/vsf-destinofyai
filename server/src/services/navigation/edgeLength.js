// Real corridor lengths for routing.
//
// The graph editor gives every new edge a placeholder length (5 m, 10 m
// between floors), so stored edge distances say little about the building:
// at Parul Sevashram a ~150 m walk added up to "32 m". Locations sit on the
// floor plan as fractions of the image, and the current plan knows its real
// size, so a same-floor edge's true length is just its length on the plan.
// Lift / stairs edges (different floors) keep the admin's value.

/**
 * Edges (pathfinder shape) with `distanceM` replaced by the measured length
 * wherever both ends are on one floor whose current plan has a real size.
 *
 * @param {Array<{fromLocationId: string, toLocationId: string, distanceM: number}>} edges
 * @param {Map<string, {floorId: string, x: number, y: number}>} locationsById
 * @param {Map<string, {widthMeters?: number|null, heightMeters?: number|null}>} planByFloor
 */
export function withMeasuredLengths(edges, locationsById, planByFloor) {
  return edges.map((e) => {
    const a = locationsById.get(e.fromLocationId);
    const b = locationsById.get(e.toLocationId);
    if (!a || !b || a.floorId !== b.floorId) return e;
    const plan = planByFloor.get(a.floorId);
    const w = plan?.widthMeters;
    const h = plan?.heightMeters;
    if (!(w > 0) || !(h > 0)) return e;
    const m = Math.hypot((b.x - a.x) * w, (b.y - a.y) * h);
    return Number.isFinite(m) ? { ...e, distanceM: Math.round(m * 10) / 10 } : e;
  });
}
