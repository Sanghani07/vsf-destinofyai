import { normDeg } from './geometry';

// Sensor maths for the walking direction.
//
// DeviceOrientation angles (W3C): the device frame is rotated from the Earth
// frame (x East, y North, z up) by Rz(alpha)·Rx(beta)·Ry(gamma).

const RAD = Math.PI / 180;

/**
 * Compass heading (deg clockwise from north) of the direction the patient is
 * facing, for ANY phone tilt.
 *
 * The old `360 − alpha` is only right with the phone lying flat. Held upright
 * in front of you (how people navigate) it barely changes when you turn. Here
 * we take two device axes in Earth coordinates and project them onto the
 * floor:
 *   - the screen's "up" edge — dominant when the phone is flat,
 *   - the camera direction (out of the back) — dominant when upright.
 * Both point away from the user, so their sum is continuous at every tilt.
 *
 * `screenAngle` is screen.orientation.angle (0, 90, 180, 270) so landscape
 * still means "the top of what you see".
 */
export function tiltCompensatedHeading(
  alpha: number,
  beta: number,
  gamma: number,
  screenAngle = 0,
): number | null {
  const cA = Math.cos(alpha * RAD), sA = Math.sin(alpha * RAD);
  const cB = Math.cos(beta * RAD), sB = Math.sin(beta * RAD);
  const cG = Math.cos(gamma * RAD), sG = Math.sin(gamma * RAD);

  // Columns of the rotation matrix = device axes in Earth coordinates (east, north).
  const xE = cA * cG - sA * sB * sG, xN = cG * sA + cA * sB * sG;
  const yE = -cB * sA, yN = cA * cB;
  const zE = cG * sA * sB + cA * sG, zN = sA * sG - cA * cG * sB;

  // Screen "up" for the current screen rotation.
  const t = screenAngle * RAD;
  const upE = Math.cos(t) * yE + Math.sin(t) * xE;
  const upN = Math.cos(t) * yN + Math.sin(t) * xN;

  // Forward = screen-up + camera direction (−z), projected on the floor.
  const fE = upE - zE;
  const fN = upN - zN;
  if (Math.hypot(fE, fN) < 1e-6) return null;
  return normDeg(Math.atan2(fE, fN) / RAD);
}

/**
 * Turning rate around the vertical (deg/s) from the gyroscope, whatever the
 * phone tilt: the rotation rate projected on the gravity direction.
 *
 * The sign convention of accelerationIncludingGravity differs between
 * browsers (iOS reports it inverted), so the result's sign is NOT guaranteed
 * to be clockwise — HeadingFusion learns the sign against the compass.
 */
export function verticalTurnRate(
  rotationRate: { alpha: number | null; beta: number | null; gamma: number | null },
  gravity: { x: number; y: number; z: number },
): number | null {
  const g = Math.hypot(gravity.x, gravity.y, gravity.z);
  if (!(g > 1)) return null;
  // rotationRate: alpha about z, beta about x, gamma about y.
  const wx = rotationRate.beta ?? 0;
  const wy = rotationRate.gamma ?? 0;
  const wz = rotationRate.alpha ?? 0;
  return (wx * gravity.x + wy * gravity.y + wz * gravity.z) / g;
}
