import { describe, expect, test } from 'vitest';
import { findPath } from '../src/services/navigation/pathfinder.js';

function loc(id, floorId = 'F') {
  return { id, name: id, type: 'Room', floorId, x: 0, y: 0 };
}

function edge(id, fromLocationId, toLocationId, distanceM, opts = {}) {
  return {
    id,
    fromLocationId,
    toLocationId,
    type: 'walk',
    distanceM,
    accessible: true,
    bidirectional: true,
    ...opts,
  };
}

describe('Dijkstra pathfinder', () => {
  test('returns the shortest path on a simple graph', () => {
    // A — 5 — B — 5 — C
    //  \           /
    //   ---- 30 ----
    const result = findPath({
      locations: [loc('A'), loc('B'), loc('C')],
      edges: [edge('e1', 'A', 'B', 5), edge('e2', 'B', 'C', 5), edge('e3', 'A', 'C', 30)],
      fromLocationId: 'A',
      toLocationId: 'C',
    });
    expect(result).not.toBeNull();
    expect(result.totalDistanceM).toBe(10);
    expect(result.nodeIds).toEqual(['A', 'B', 'C']);
    expect(result.steps.map((s) => s.edge.id)).toEqual(['e1', 'e2']);
  });

  test('returns same node when from === to', () => {
    const result = findPath({
      locations: [loc('A')],
      edges: [],
      fromLocationId: 'A',
      toLocationId: 'A',
    });
    expect(result).toEqual({ nodeIds: ['A'], steps: [], totalDistanceM: 0 });
  });

  test('returns null when no path exists', () => {
    const result = findPath({
      locations: [loc('A'), loc('B'), loc('C')],
      edges: [edge('e', 'A', 'B', 5)], // C is isolated
      fromLocationId: 'A',
      toLocationId: 'C',
    });
    expect(result).toBeNull();
  });

  test('respects bidirectional=false (one-way edges)', () => {
    const result = findPath({
      locations: [loc('A'), loc('B')],
      edges: [edge('e', 'A', 'B', 5, { bidirectional: false })],
      fromLocationId: 'B',
      toLocationId: 'A',
    });
    expect(result).toBeNull();
  });

  test('accessibleOnly skips inaccessible edges (e.g. stairs)', () => {
    const result = findPath({
      locations: [loc('A'), loc('B'), loc('C')],
      edges: [
        edge('e1', 'A', 'B', 10),
        edge('e2', 'A', 'C', 3, { type: 'stairs', accessible: false }),
        edge('e3', 'B', 'C', 10),
      ],
      fromLocationId: 'A',
      toLocationId: 'C',
      accessibleOnly: true,
    });
    expect(result).not.toBeNull();
    expect(result.totalDistanceM).toBe(20);
    expect(result.nodeIds).toEqual(['A', 'B', 'C']);
  });

  test('accessibleOnly returns null if no accessible path exists', () => {
    const result = findPath({
      locations: [loc('A'), loc('B')],
      edges: [edge('e', 'A', 'B', 5, { type: 'stairs', accessible: false })],
      fromLocationId: 'A',
      toLocationId: 'B',
      accessibleOnly: true,
    });
    expect(result).toBeNull();
  });

  test('picks lower total distance via a longer hop count', () => {
    const result = findPath({
      locations: [loc('A'), loc('B'), loc('C'), loc('D')],
      edges: [
        edge('e1', 'A', 'D', 100),
        edge('e2', 'A', 'B', 5),
        edge('e3', 'B', 'C', 5),
        edge('e4', 'C', 'D', 5),
      ],
      fromLocationId: 'A',
      toLocationId: 'D',
    });
    expect(result.totalDistanceM).toBe(15);
    expect(result.nodeIds).toEqual(['A', 'B', 'C', 'D']);
  });
});
