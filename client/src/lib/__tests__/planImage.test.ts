import { describe, expect, it } from 'vitest';
import { footprintOutline, inkAlpha, keepMainDrawing, paperInk, unblendFromWhite } from '../planImage';

describe('footprintOutline', () => {
  it('traces the outer walls of the drawn building', () => {
    // 200×200 sheet: a room from (40,40) to (160,120) with a doorway gap.
    const W = 200, H = 200;
    const a = new Uint8ClampedArray(W * H);
    const ink = (x: number, y: number) => (a[y * W + x] = 255);
    for (let x = 40; x <= 160; x++) { ink(x, 40); ink(x, 120); }
    for (let y = 40; y <= 120; y++) { ink(40, y); if (y < 70 || y > 74) ink(160, y); }
    const o = footprintOutline(a, W, H)!;
    expect(o).not.toBeNull();
    const xs = o.map(([x]) => x), ys = o.map(([, y]) => y);
    // Hugs the walls (within a couple of grid cells) and doesn't leak through the doorway.
    expect(Math.min(...xs)).toBeCloseTo(0.2, 1);
    expect(Math.max(...xs)).toBeCloseTo(0.8, 1);
    expect(Math.min(...ys)).toBeCloseTo(0.2, 1);
    expect(Math.max(...ys)).toBeCloseTo(0.6, 1);
  });

  it('returns null for a blank sheet', () => {
    expect(footprintOutline(new Uint8ClampedArray(100 * 100), 100, 100)).toBeNull();
  });
});

describe('keepMainDrawing', () => {
  // 100×100 sheet: border frame, a building (two rooms), a room label just
  // inside it, and a title far away at the bottom.
  const W = 100, H = 100;
  const sheet = () => {
    const a = new Uint8ClampedArray(W * H);
    const ink = (x: number, y: number) => (a[y * W + x] = 255);
    for (let i = 2; i <= 97; i++) { ink(i, 2); ink(i, 97); ink(2, i); ink(97, i); } // frame
    for (let x = 30; x <= 70; x++) { ink(x, 20); ink(x, 60); }
    for (let y = 20; y <= 60; y++) { ink(30, y); ink(70, y); ink(50, y); }
    for (let x = 33; x <= 38; x++) ink(x, 40); // label inside a room, beside its wall
    for (let x = 60; x <= 85; x++) ink(x, 90); // title
    return a;
  };
  const at = (a: Uint8ClampedArray, x: number, y: number) => a[y * W + x];

  it('keeps the building and what sits beside it, drops the frame and far text', () => {
    const a = sheet();
    expect(keepMainDrawing(a, W, H)).toBe(true);
    expect(at(a, 30, 30)).toBe(255); // wall
    expect(at(a, 35, 40)).toBe(255); // room label
    expect(at(a, 2, 50)).toBe(0); // frame
    expect(at(a, 70, 90)).toBe(0); // title
  });

  it('leaves a blank sheet alone', () => {
    expect(keepMainDrawing(new Uint8ClampedArray(W * H), W, H)).toBe(false);
  });
});

describe('inkAlpha', () => {
  it('makes white paper see-through', () => {
    expect(inkAlpha(255, 255, 255, 255)).toBe(0);
  });

  it('keeps black and coloured lines opaque', () => {
    expect(inkAlpha(20, 20, 20, 255)).toBe(255);
    expect(inkAlpha(230, 30, 30, 255)).toBe(255); // red wall
    expect(inkAlpha(40, 60, 220, 255)).toBe(255); // blue window
  });

  it('fades anti-aliased edges and keeps transparent pixels transparent', () => {
    const edge = inkAlpha(220, 220, 220, 255);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(255);
    expect(inkAlpha(0, 0, 0, 0)).toBe(0);
  });
});

describe('paperInk + unblendFromWhite', () => {
  it('reproduces every original pixel exactly when drawn back over white', () => {
    for (const px of [[255, 255, 255], [30, 30, 30], [230, 40, 40], [120, 130, 170], [200, 210, 235], [250, 180, 180]]) {
      const d = new Uint8ClampedArray([...px, 255]);
      const a = paperInk(d[0]!, d[1]!, d[2]!, d[3]!) / 255;
      unblendFromWhite(d, 0);
      for (let c = 0; c < 3; c++) expect(Math.abs(255 * (1 - a) + d[c]! * a - px[c]!)).toBeLessThanOrEqual(1);
    }
  });
});

describe('unblendFromWhite', () => {
  it('recovers the true line colour from a pixel half-blended with white paper', () => {
    // Pure red (255,0,0) mixed 50/50 with white → (255,128,128).
    const d = new Uint8ClampedArray([255, 128, 128, 255]);
    unblendFromWhite(d, 0);
    expect(d[0]).toBe(255);
    expect(d[1]).toBeLessThan(5);
    expect(d[2]).toBeLessThan(5);
  });

  it('leaves white paper unchanged', () => {
    const d = new Uint8ClampedArray([255, 255, 255, 255]);
    unblendFromWhite(d, 0);
    expect([...d]).toEqual([255, 255, 255, 255]);
  });
});
