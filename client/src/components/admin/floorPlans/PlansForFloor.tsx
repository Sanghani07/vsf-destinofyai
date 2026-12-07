import { useMemo, useState } from 'react';
import { Map, UploadCloud } from 'lucide-react';
import type { Floor } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useFloorPlansForFloor } from '@/hooks/useFloorPlans';
import { extractApiError } from '@/lib/api';
import { FloorPlanCard } from './FloorPlanCard';
import { UploadDialog } from './UploadDialog';

export function PlansForFloor({ floor }: { floor: Floor }) {
  const [uploadOpen, setUploadOpen] = useState(false);
  const { data: plans, isLoading, isError, error } = useFloorPlansForFloor(floor.id);

  const current = useMemo(() => plans?.find((p) => p.isCurrent) ?? null, [plans]);

  return (
    <section className="rounded-xl border bg-card/40 p-5">
      <header className="flex items-center justify-between gap-3 pb-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">{floor.name}</h3>
          <p className="text-xs text-muted-foreground">Order #{floor.order}</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
          <UploadCloud className="h-3.5 w-3.5" />
          {current ? 'Replace plan' : 'Upload plan'}
        </Button>
      </header>

      {isLoading && (
        <div className="rounded-xl border border-border/70 bg-card p-4">
          <div className="grid gap-4 md:grid-cols-[200px_1fr]">
            <Skeleton className="aspect-[4/3] w-full md:h-full" />
            <div className="space-y-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-6 w-32 rounded-full" />
            </div>
          </div>
        </div>
      )}

      {isError && (
        <p className="text-sm text-destructive">{extractApiError(error).message}</p>
      )}

      {!isLoading && !isError && !current && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-background/60 px-6 py-10 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Map className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium">No plan uploaded yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload an image; AI will extract rooms automatically.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => setUploadOpen(true)}
            className="gradient-teal text-primary-foreground"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            Upload plan
          </Button>
        </div>
      )}

      {!isLoading && current && (
        <FloorPlanCard plan={current} onReplace={() => setUploadOpen(true)} />
      )}

      <UploadDialog open={uploadOpen} onOpenChange={setUploadOpen} floor={floor} />
    </section>
  );
}
