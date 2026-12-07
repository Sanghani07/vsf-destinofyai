import { useEffect, useMemo, useState } from 'react';
import type { RouteFloor, RouteWaypoint } from '@destinofy/shared';
import { cn } from '@/lib/utils';

interface Props {
  floor: RouteFloor;
  waypoints: RouteWaypoint[];
  /** When true, shows the pulsing "You are here" pin if the origin is on this floor. */
  showOrigin?: boolean;
  /** Highlight the destination on its floor. */
  destinationLocationId?: string;
  /** Animate the polyline drawing on mount and when the floor changes. */
  animate?: boolean;
}

/**
 * Floor plan + route polyline + pins.
 *
 * The floor plan image dictates the aspect ratio. SVG overlay (viewBox
 * `0 0 100 100`, preserveAspectRatio="none") draws the route in normalised
 * coords, then absolutely-positioned divs draw the pulsing/destination pins
 * so they always render as circles regardless of aspect ratio.
 */
export function PatientMap({
  floor,
  waypoints,
  showOrigin,
  destinationLocationId,
  animate = true,
}: Props) {
  const [drawn, setDrawn] = useState(false);

  const segment = useMemo(
    () => waypoints.filter((w) => w.floorId === floor.id),
    [waypoints, floor.id],
  );

  // Trigger animation when the floor segment changes.
  useEffect(() => {
    if (!animate) {
      setDrawn(true);
      return;
    }
    setDrawn(false);
    const id = window.requestAnimationFrame(() => setDrawn(true));
    return () => window.cancelAnimationFrame(id);
  }, [floor.id, animate]);

  const pathD = useMemo(() => {
    if (segment.length < 2) return null;
    return segment
      .map((w, i) => `${i === 0 ? 'M' : 'L'} ${w.x * 100} ${w.y * 100}`)
      .join(' ');
  }, [segment]);

  const origin = showOrigin ? segment[0] : null;
  const destination = segment.find((w) => w.locationId === destinationLocationId) ?? null;

  return (
    <div className="relative w-full overflow-hidden rounded-xl border bg-secondary/50">
      {floor.planUrl ? (
        <img
          src={floor.planUrl}
          alt={`${floor.name} floor plan`}
          className="block w-full h-auto"
          draggable={false}
        />
      ) : (
        <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">
          Floor plan not uploaded yet for {floor.name}.
        </div>
      )}

      {floor.planUrl && (
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          {pathD && (
            <>
              {/* shadow */}
              <path
                d={pathD}
                fill="none"
                stroke="rgba(15, 23, 42, 0.18)"
                strokeWidth={1.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pathLength={100}
                strokeDasharray={100}
                strokeDashoffset={drawn ? 0 : 100}
                style={{ transition: 'stroke-dashoffset 1.4s ease-out' }}
              />
              {/* primary route */}
              <path
                d={pathD}
                fill="none"
                stroke="hsl(var(--primary))"
                strokeWidth={1.1}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                pathLength={100}
                strokeDasharray={100}
                strokeDashoffset={drawn ? 0 : 100}
                style={{ transition: 'stroke-dashoffset 1.4s ease-out' }}
              />
            </>
          )}
        </svg>
      )}

      {/* Step markers — numbered circles at intermediate waypoints. */}
      {segment.slice(1, -1).map((w, i) => (
        <span
          key={w.locationId}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-background text-[10px] font-semibold text-foreground shadow-soft ring-2 ring-primary/60"
          style={{
            left: `${w.x * 100}%`,
            top: `${w.y * 100}%`,
            width: 18,
            height: 18,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={w.name}
        >
          {i + 1}
        </span>
      ))}

      {origin && (
        <span
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${origin.x * 100}%`, top: `${origin.y * 100}%` }}
          aria-label="You are here"
        >
          <span className="relative flex">
            <span className="absolute inline-flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 left-1/2 top-1/2 animate-ping rounded-full bg-primary/60" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-primary ring-2 ring-background shadow-elevate" />
          </span>
        </span>
      )}

      {destination && (
        <span
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full"
          style={{ left: `${destination.x * 100}%`, top: `${destination.y * 100}%` }}
          aria-label={`Destination: ${destination.name}`}
        >
          <span
            className={cn(
              'inline-flex flex-col items-center',
              'rounded-lg gradient-teal text-primary-foreground shadow-elevate',
              'px-2 py-1 text-[11px] font-semibold whitespace-nowrap',
            )}
          >
            {destination.name}
          </span>
          <span className="mx-auto mt-0.5 block h-2 w-2 rotate-45 bg-primary" />
        </span>
      )}
    </div>
  );
}
