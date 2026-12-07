import { describe, expect, test } from 'vitest';
import { withMeasuredLengths } from '../src/services/navigation/edgeLength.js';

// 100 m × 200 m plan on floor F1; F2 has no real size.
const locations = new Map([
  ['a', { floorId: 'F1', x: 0.1, y: 0.1 }],
  ['b', { floorId: 'F1', x: 0.4, y: 0.1 }], // 30 m east of a
  ['c', { floorId: 'F1', x: 0.4, y: 0.25 }], // 30 m south of b
  ['d', { floorId: 'F2', x: 0.4, y: 0.25 }],
  ['e', { floorId: 'F2', x: 0.9, y: 0.25 }],
]);
const plans = new Map([['F1', { widthMeters: 100, heightMeters: 200 }], ['F2', { widthMeters: null }]]);
const edge = (from, to, distanceM = 5) => ({ fromLocationId: from, toLocationId: to, distanceM });

describe('withMeasuredLengths', () => {
  test('replaces placeholder lengths with the length on the plan', () => {
    const [ab, bc] = withMeasuredLengths([edge('a', 'b'), edge('b', 'c')], locations, plans);
    expect(ab.distanceM).toBe(30);
    expect(bc.distanceM).toBe(30);
  });

  test('keeps the stored length between floors (lift / stairs) and without a real plan size', () => {
    const [lift, noSize] = withMeasuredLengths([edge('c', 'd', 10), edge('d', 'e', 7)], locations, plans);
    expect(lift.distanceM).toBe(10);
    expect(noSize.distanceM).toBe(7);
  });

  test('leaves edges with unknown ends untouched and never mutates the input', () => {
    const input = [edge('a', 'zzz'), edge('a', 'b')];
    const out = withMeasuredLengths(input, locations, plans);
    expect(out[0]).toBe(input[0]);
    expect(input[1].distanceM).toBe(5);
  });
});
