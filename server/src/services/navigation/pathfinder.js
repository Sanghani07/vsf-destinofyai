// Lean wrappers so callers can pass Mongoose `.lean()` docs directly into
// the pathfinder without dragging Mongoose types into this pure module.

export function toPathfinderLocation(loc) {
  return {
    id: String(loc._id),
    name: loc.name,
    type: loc.type,
    floorId: String(loc.floorId),
    x: loc.x,
    y: loc.y,
  };
}

export function toPathfinderEdge(edge) {
  return {
    id: String(edge._id),
    fromLocationId: String(edge.fromLocationId),
    toLocationId: String(edge.toLocationId),
    type: edge.type,
    distanceM: edge.distanceM,
    direction: edge.direction ?? null,
    accessible: edge.accessible,
    landmark: edge.landmark ?? null,
    bidirectional: edge.bidirectional,
  };
}

// Dijkstra's shortest-path algorithm.
//
// The graph is small (typically <500 nodes per venue) so the textbook
// O(V^2) implementation with an array scan is fast enough — no heap
// needed. Distances are in metres; lift/stairs edges contribute a small
// baseline distance (defined by admin in the editor).
export function findPath({
  locations,
  edges,
  fromLocationId,
  toLocationId,
  accessibleOnly = false,
}) {
  if (fromLocationId === toLocationId) {
    return { nodeIds: [fromLocationId], steps: [], totalDistanceM: 0 };
  }

  // Build adjacency list. Each entry: { to, edge }.
  const adj = new Map();
  for (const loc of locations) adj.set(loc.id, []);

  for (const e of edges) {
    if (accessibleOnly && !e.accessible) continue;
    if (!adj.has(e.fromLocationId) || !adj.has(e.toLocationId)) continue;
    adj.get(e.fromLocationId).push({ to: e.toLocationId, edge: e });
    if (e.bidirectional) {
      adj.get(e.toLocationId).push({ to: e.fromLocationId, edge: e });
    }
  }

  // Standard Dijkstra.
  const dist = new Map();
  const prev = new Map();
  const visited = new Set();
  dist.set(fromLocationId, 0);

  while (true) {
    let current = null;
    let currentDist = Infinity;
    for (const [id, d] of dist) {
      if (!visited.has(id) && d < currentDist) {
        currentDist = d;
        current = id;
      }
    }
    if (current === null) break;
    if (current === toLocationId) break;
    visited.add(current);

    const neighbors = adj.get(current) ?? [];
    for (const { to, edge } of neighbors) {
      if (visited.has(to)) continue;
      const candidate = currentDist + Math.max(0, edge.distanceM);
      if (candidate < (dist.get(to) ?? Infinity)) {
        dist.set(to, candidate);
        prev.set(to, { from: current, edge });
      }
    }
  }

  if (!dist.has(toLocationId)) return null;

  // Walk predecessors back to the start.
  const nodeIds = [];
  const steps = [];
  let cursor = toLocationId;
  let safety = locations.length + 1;
  while (cursor && cursor !== fromLocationId && safety-- > 0) {
    nodeIds.unshift(cursor);
    const p = prev.get(cursor);
    if (!p) return null;
    steps.unshift({ fromLocationId: p.from, toLocationId: cursor, edge: p.edge });
    cursor = p.from;
  }
  if (cursor !== fromLocationId) return null;
  nodeIds.unshift(fromLocationId);

  return { nodeIds, steps, totalDistanceM: dist.get(toLocationId) ?? 0 };
}

// Walking-time heuristic: 1 metre per second + 15 seconds per lift / stairs
// traversal. Returns minutes rounded to whole numbers, minimum 1.
export function estimateMinutes(steps) {
  let seconds = 0;
  for (const s of steps) {
    if (s.edge.type === 'walk' || s.edge.type === 'ramp') {
      seconds += s.edge.distanceM;
    } else {
      seconds += 15 + s.edge.distanceM;
    }
  }
  return Math.max(1, Math.round(seconds / 60));
}
