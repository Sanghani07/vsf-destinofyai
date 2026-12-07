// Cartoon person marking the patient's live position on the SchematicMap.
//
// - Swings legs/arms only while real steps are being detected (`walking`).
// - Stands upright on screen even when the map is rotated (counter-rotation),
//   and flips to face left/right in the direction of travel.
// - A translucent cone at the feet shows the exact facing direction.
// - Colour carries state: on the route / off the route / not tracking.
// All drawing is inline SVG in map units; the figure's size is passed in so
// it stays the same size on screen at every zoom level.

export type PersonTone = 'on' | 'off' | 'idle';

const TONE: Record<PersonTone, { shirt: string; shade: string }> = {
  on:   { shirt: '#14b8a6', shade: '#0f8f82' },
  off:  { shirt: '#f97316', shade: '#c2570f' },
  idle: { shirt: '#94a3b8', shade: '#64748b' },
};
const SKIN = '#f5c9a1';
const HAIR = '#3b2a20';
const PANTS = '#334155';
const SHOE = '#0f172a';
const OUTLINE = 'rgba(255,255,255,0.9)';

export interface WalkingPersonProps {
  cx: number;
  cy: number;
  /** Figure height in map (SVG) units. */
  height: number;
  tone: PersonTone;
  walking: boolean;
  /** Facing direction in SVG space, degrees clockwise from up; null = unknown. */
  facingDeg: number | null;
  /** Current map rotation (degrees) — the figure is counter-rotated to stay upright. */
  mapRotation: number;
  /** Accuracy radius in map units, or null to hide the circle. */
  accuracyR: number | null;
  reducedMotion: boolean;
}

export function WalkingPerson({
  cx, cy, height, tone, walking, facingDeg, mapRotation, accuracyR, reducedMotion,
}: WalkingPersonProps) {
  const c = TONE[tone];
  const s = height / 100; // figure is drawn in a 100-unit-tall box, feet at (50, 100)
  const animate = walking && !reducedMotion;

  // Face left when, as seen on screen, the travel direction points left.
  const screenDeg = facingDeg != null ? facingDeg + mapRotation : 90;
  const faceLeft = Math.sin((screenDeg * Math.PI) / 180) < 0;

  // Facing cone: wedge pointing "up" (bearing 0), rotated to the facing direction.
  const R = height * 0.95;
  const half = (28 * Math.PI) / 180;
  const cone =
    `M${cx},${cy} L${cx - R * Math.sin(half)},${cy - R * Math.cos(half)} ` +
    `A${R},${R} 0 0 1 ${cx + R * Math.sin(half)},${cy - R * Math.cos(half)} Z`;

  const swing = (from: number, to: number, pivot: string) =>
    animate ? (
      <animateTransform
        attributeName="transform"
        type="rotate"
        values={`${from} ${pivot};${to} ${pivot};${from} ${pivot}`}
        dur="0.6s"
        repeatCount="indefinite"
      />
    ) : null;

  const HIP = '50 62';
  const SHOULDER = '50 37';

  return (
    <g role="img" aria-label="Your position">
      <title>Your position</title>

      {accuracyR != null && accuracyR > 0 && (
        <circle cx={cx} cy={cy} r={accuracyR} fill={c.shirt} fillOpacity={0.1}
          stroke={c.shirt} strokeOpacity={0.4} strokeWidth={height * 0.02} />
      )}

      {facingDeg != null && (
        <path d={cone} fill={c.shirt} opacity={0.3} transform={`rotate(${facingDeg}, ${cx}, ${cy})`} />
      )}

      {/* Ground shadow */}
      <ellipse cx={cx} cy={cy} rx={height * 0.2} ry={height * 0.06} fill="#000" opacity={0.35} />

      {/* Upright on screen regardless of map rotation */}
      <g transform={`rotate(${-mapRotation}, ${cx}, ${cy})`}>
        <g transform={`translate(${cx - 50 * s}, ${cy - 100 * s}) scale(${s})`}>
          <g transform={faceLeft ? 'translate(100,0) scale(-1,1)' : undefined}>
            <g>
              {animate && (
                <animateTransform attributeName="transform" type="translate"
                  values="0 0;0 -2.5;0 0" dur="0.3s" repeatCount="indefinite" />
              )}

              {/* Back arm */}
              <g transform={animate ? undefined : `rotate(8 ${SHOULDER})`}>
                {swing(22, -22, SHOULDER)}
                <rect x={46.5} y={37} width={7} height={22} rx={3.5} fill={c.shade} stroke={OUTLINE} strokeWidth={1.2} />
                <circle cx={50} cy={60} r={3.6} fill={SKIN} />
              </g>

              {/* Back leg */}
              <g transform={animate ? undefined : `rotate(-5 ${HIP})`}>
                {swing(-24, 24, HIP)}
                <rect x={45.5} y={60} width={9} height={32} rx={4} fill={PANTS} stroke={OUTLINE} strokeWidth={1.2} />
                <ellipse cx={53} cy={93.5} rx={7.5} ry={4} fill={SHOE} />
              </g>

              {/* Torso + belt */}
              <rect x={37} y={31} width={26} height={33} rx={10} fill={c.shirt} stroke={OUTLINE} strokeWidth={1.4} />
              <rect x={38} y={57} width={24} height={8} rx={3} fill={PANTS} />

              {/* Front leg */}
              <g transform={animate ? undefined : `rotate(5 ${HIP})`}>
                {swing(24, -24, HIP)}
                <rect x={45.5} y={60} width={9} height={32} rx={4} fill={PANTS} stroke={OUTLINE} strokeWidth={1.2} />
                <ellipse cx={53} cy={93.5} rx={7.5} ry={4} fill={SHOE} />
              </g>

              {/* Front arm */}
              <g transform={animate ? undefined : `rotate(-8 ${SHOULDER})`}>
                {swing(-22, 22, SHOULDER)}
                <rect x={46.5} y={37} width={7} height={22} rx={3.5} fill={c.shirt} stroke={OUTLINE} strokeWidth={1.2} />
                <circle cx={50} cy={60} r={3.6} fill={SKIN} />
              </g>

              {/* Neck + head */}
              <rect x={47} y={25} width={7} height={8} fill={SKIN} />
              <circle cx={51} cy={16} r={12} fill={SKIN} stroke={OUTLINE} strokeWidth={1.4} />
              <path d="M39,15 A12,12 0 0 1 63,13 Q57,6 50,7 Q42,8 39,15 Z" fill={HAIR} />
              <circle cx={56.5} cy={16} r={1.7} fill="#1f2937" />
              <path d="M54,21.5 Q57,23.5 60,21.5" stroke="#9a3412" strokeWidth={1.3} fill="none" strokeLinecap="round" />
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}
