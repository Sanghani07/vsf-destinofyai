import { describe, expect, test } from 'vitest';
import { tiltCompensatedHeading, verticalTurnRate } from '../compass';
import { HeadingFusion } from '../headingFusion';
import { angleDiff } from '../geometry';

const near = (a: number, b: number, tol = 1) => expect(Math.abs(angleDiff(a, b))).toBeLessThanOrEqual(tol);

describe('tiltCompensatedHeading', () => {
  test('flat phone: same as the classic 360 − alpha', () => {
    near(tiltCompensatedHeading(0, 0, 0)!, 0);
    near(tiltCompensatedHeading(90, 0, 0)!, 270);
    near(tiltCompensatedHeading(270, 0, 0)!, 90);
  });

  test('THE BUG: phone held upright still reports where you face', () => {
    // Upright (beta 80°) and turned to face east: alpha = 270.
    near(tiltCompensatedHeading(270, 80, 0)!, 90);
    near(tiltCompensatedHeading(180, 80, 0)!, 180);
  });

  test('turning 90° left while holding the phone upright changes the heading by 90°', () => {
    const a = tiltCompensatedHeading(0, 70, 0)!;
    const b = tiltCompensatedHeading(90, 70, 0)!; // alpha grows anticlockwise = turning left
    near(angleDiff(b, a), -90);
  });

  test('works at every tilt from flat to upright (no jump)', () => {
    for (let beta = 0; beta <= 90; beta += 10) near(tiltCompensatedHeading(300, beta, 0)!, 60);
  });

  test('landscape screen: forward is the top of what the user sees', () => {
    // Flat, screen rotated 90°: the screen's up edge is the device's +x axis.
    near(tiltCompensatedHeading(0, 0, 0, 90)!, 90);
  });
});

describe('verticalTurnRate', () => {
  test('turning a flat phone = rotation about z, projected on gravity', () => {
    expect(verticalTurnRate({ alpha: 30, beta: 0, gamma: 0 }, { x: 0, y: 0, z: 9.81 })).toBeCloseTo(30);
  });
  test('turning an upright phone = rotation about its y axis', () => {
    expect(verticalTurnRate({ alpha: 0, beta: 0, gamma: 30 }, { x: 0, y: 9.81, z: 0 })).toBeCloseTo(30);
  });
  test('no gravity reading → unknown', () => {
    expect(verticalTurnRate({ alpha: 30, beta: 0, gamma: 0 }, { x: 0, y: 0, z: 0 })).toBeNull();
  });
});

describe('HeadingFusion', () => {
  test('THE BUG: a stale compass gives NO heading instead of the old one', () => {
    const f = new HeadingFusion();
    f.onCompass(0, 0);
    expect(f.heading(100)).toBe(0);
    expect(f.heading(5000)).toBeNull(); // compass silent, no gyro
  });

  test('untrusted (inaccurate) readings are ignored', () => {
    const f = new HeadingFusion();
    f.onCompass(0, 0);
    f.onCompass(180, 50, false);
    expect(f.heading(60)).toBe(0);
  });

  test('gyro turns the heading instantly even while the compass is disturbed', () => {
    const f = new HeadingFusion({ initialSign: 1 });
    // walking north, compass + gyro alive at 50 Hz
    let t = 0;
    for (; t < 1000; t += 20) { f.onGyro(0, t); f.onCompass(0, t); }
    // turn 90° right in 1 s; compass stuck at 0 (steel pillar), marked untrusted
    for (; t < 2000; t += 20) { f.onGyro(90, t); f.onCompass(0, t, false); }
    near(f.heading(t)!, 90, 3);
  });

  test('learns the gyro sign from the compass when the guess is wrong', () => {
    const f = new HeadingFusion({ initialSign: 1 }); // true sign is −1
    let t = 0;
    let compass = 0;
    const turn = (rateTrueCW: number, ms: number) => {
      const end = t + ms;
      for (; t < end; t += 20) {
        compass = (compass + (rateTrueCW * 20) / 1000 + 360) % 360;
        f.onGyro(-rateTrueCW, t); // this device reports the opposite sign
        f.onCompass(compass, t);
      }
    };
    turn(0, 500);
    for (let i = 0; i < 4; i++) turn(i % 2 ? -90 : 90, 1000);
    expect(f.gyroSign).toBe(-1);
    // With the sign learned, a turn with a disturbed compass is followed correctly.
    const before = f.heading(t)!;
    const end = t + 1000;
    for (; t < end; t += 20) { f.onGyro(-90, t); f.onCompass(before, t, false); }
    near(angleDiff(f.heading(t)!, before), 90, 5);
  });

  test('compass slowly corrects gyro drift', () => {
    const f = new HeadingFusion({ initialSign: 1 });
    let t = 0;
    for (; t < 1000; t += 20) { f.onGyro(0, t); f.onCompass(0, t); }
    for (; t < 11000; t += 20) { f.onGyro(3, t); f.onCompass(0, t); } // 3°/s drift for 10 s
    near(f.heading(t)!, 0, 8);
  });
});
