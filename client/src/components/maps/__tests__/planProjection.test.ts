import { describe, expect, it } from 'vitest';
import { squareToQuad } from '../planProjection';

function apply(m: number[], u: number, v: number) {
  const [a, b, c, d, e, f, g, h] = m as [number, number, number, number, number, number, number, number];
  const w = g * u + h * v + 1;
  return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w };
}

describe('squareToQuad', () => {
  const cases: Record<string, Array<{ x: number; y: number }>> = {
    'axis-aligned rectangle': [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 80 }, { x: 10, y: 80 }],
    'rotated square': [{ x: 50, y: 0 }, { x: 100, y: 50 }, { x: 50, y: 100 }, { x: 0, y: 50 }],
    'perspective trapezoid (tilted map)': [{ x: 40, y: 10 }, { x: 160, y: 10 }, { x: 200, y: 120 }, { x: 0, y: 120 }],
  };

  for (const [name, [p0, p1, p2, p3]] of Object.entries(cases)) {
    it(`maps the unit square's corners onto a ${name}`, () => {
      const m = squareToQuad(p0!, p1!, p2!, p3!);
      const got = [apply(m, 0, 0), apply(m, 1, 0), apply(m, 1, 1), apply(m, 0, 1)];
      [p0, p1, p2, p3].forEach((want, i) => {
        expect(got[i]!.x).toBeCloseTo(want!.x, 6);
        expect(got[i]!.y).toBeCloseTo(want!.y, 6);
      });
    });
  }
});
