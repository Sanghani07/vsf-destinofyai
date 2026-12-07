import { describe, expect, test } from 'vitest';
import { HeadingWindow, classify, judgeStep, turnSide, type SegmentContext } from '../direction';

describe('classify', () => {
  test('within 45° of the route is on track', () => {
    expect(classify(270, 270)).toBe('OK');
    expect(classify(310, 270)).toBe('OK');
    expect(classify(10, 350)).toBe('OK'); // across the 0/360 wrap
  });

  test('a 45° turn into a side corridor is no longer "on track"', () => {
    expect(classify(320, 270)).toBe('SIDEWAYS');
  });

  test('45°–120° off is sideways (a left or right turn)', () => {
    expect(classify(0, 270)).toBe('SIDEWAYS');
    expect(classify(180, 270)).toBe('SIDEWAYS');
  });

  test('more than 120° off is the wrong way', () => {
    expect(classify(90, 270)).toBe('WRONG_WAY');
    expect(classify(60, 270)).toBe('WRONG_WAY');
    expect(classify(170, 350)).toBe('WRONG_WAY');
  });
});

describe('turnSide', () => {
  test('clockwise is right, anticlockwise is left, small bends are not turns', () => {
    expect(turnSide(0, 90)).toBe('right');
    expect(turnSide(0, 270)).toBe('left');
    expect(turnSide(350, 10)).toBeNull();
  });
});

describe('judgeStep', () => {
  // Corridor heading "up" (0°), long, with a RIGHT turn (to 90°) at its end.
  const mid: SegmentContext = { bearing: 0, prevBearing: null, nextBearing: 90, fromStartM: 20, toEndM: 20 };

  test('no fresh direction → UNKNOWN (the dot must not advance on faith)', () => {
    expect(judgeStep(null, mid).verdict).toBe('UNKNOWN');
  });

  test('walking along the corridor is OK', () => {
    expect(judgeStep(5, mid)).toEqual({ verdict: 'OK', takeTurn: false, turn: null });
  });

  test('THE BUG: turning left mid-corridor is not OK', () => {
    expect(judgeStep(270, mid).verdict).toBe('SIDEWAYS');
  });

  test('THE BUG: turning right mid-corridor (before the real corner) is not OK', () => {
    expect(judgeStep(90, mid).verdict).toBe('SIDEWAYS');
  });

  test('turning right a little before the corner takes the corner', () => {
    const near = { ...mid, fromStartM: 38, toEndM: 2 };
    expect(judgeStep(90, near)).toEqual({ verdict: 'OK', takeTurn: true, turn: null });
  });

  test('turning LEFT at a corner where the route turns right is a wrong turn', () => {
    const near = { ...mid, fromStartM: 38, toEndM: 2 };
    expect(judgeStep(270, near)).toMatchObject({ verdict: 'WRONG_TURN', turn: 'right' });
  });

  test('approach zone can be widened for long corridors', () => {
    const early = { ...mid, toEndM: 6, approachZoneM: 7 };
    expect(judgeStep(90, early).takeTurn).toBe(true);
  });

  // Just past a corner: current segment goes right (90°), previous went up (0°).
  const pastCorner: SegmentContext = { bearing: 90, prevBearing: 0, nextBearing: null, fromStartM: 0, toEndM: 30 };

  test('walking straight on past the corner = missed the turn', () => {
    expect(judgeStep(0, pastCorner)).toMatchObject({ verdict: 'MISSED_TURN', turn: 'right' });
  });

  test('turning left instead of right at the corner = wrong turn', () => {
    expect(judgeStep(270, pastCorner)).toMatchObject({ verdict: 'WRONG_TURN', turn: 'right' });
  });

  test('turning back the way you came = wrong way', () => {
    expect(judgeStep(180, pastCorner).verdict).toBe('WRONG_WAY');
  });

  test('taking the corner correctly is OK', () => {
    expect(judgeStep(85, pastCorner).verdict).toBe('OK');
  });
});

describe('HeadingWindow', () => {
  test('averages a phone swinging ±30° around the true direction', () => {
    const w = new HeadingWindow(3);
    [240, 300, 270].forEach((b) => w.push(b));
    expect(w.mean()).toBeCloseTo(270, 5);
    expect(w.reliable()).toBe(true);
  });

  test('a 90° turn shows up on the very next step (not averaged away)', () => {
    const w = new HeadingWindow(3);
    [0, 0, 0, 270].forEach((b) => w.push(b));
    expect(w.mean()).toBeCloseTo(270, 5);
  });

  test('a single real turn-around keeps the compass trusted', () => {
    const w = new HeadingWindow(3);
    [270, 270, 90, 90].forEach((b) => w.push(b));
    expect(w.reliable()).toBe(true);
    expect(w.mean()).toBeCloseTo(90, 0);
  });

  test('erratic jumps (magnetic interference) mark it unreliable', () => {
    const w = new HeadingWindow(3);
    [270, 90, 280, 100].forEach((b) => w.push(b));
    expect(w.reliable()).toBe(false);
  });

  test('empty window has no direction', () => {
    expect(new HeadingWindow().mean()).toBeNull();
  });
});
