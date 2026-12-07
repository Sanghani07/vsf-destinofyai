import type { RouteFloor } from '@destinofy/shared';
import { cn } from '@/lib/utils';

interface Props {
  floors: RouteFloor[];
  current: string;
  onChange: (floorId: string) => void;
  /** Floor id where "You" start — gets a teal "Start" badge */
  originFloorId?: string;
  /** Floor id where the destination is — gets a red "Destination" badge */
  destinationFloorId?: string;
}

export function FloorSwitcher({ floors, current, onChange, originFloorId, destinationFloorId }: Props) {
  if (floors.length <= 1) return null;
  return (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Floor switcher">
      {floors.map((f) => {
        const active = f.id === current;
        const isOrigin = f.id === originFloorId;
        const isDest   = f.id === destinationFloorId;
        return (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(f.id)}
            className={cn(
              'relative flex flex-col items-center rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-colors',
              active
                ? 'border-primary/40 bg-accent text-accent-foreground shadow-soft'
                : 'border-border bg-background text-muted-foreground hover:bg-secondary hover:text-foreground',
            )}
          >
            <span>{f.name}</span>
            {(isOrigin || isDest) && (
              <span
                className="mt-0.5 text-[10px] font-semibold leading-none"
                style={{ color: isOrigin ? '#14b8a6' : '#ef4444' }}
              >
                {isOrigin && isDest ? '● You + Destination' : isOrigin ? '● You are here' : '● Destination'}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
