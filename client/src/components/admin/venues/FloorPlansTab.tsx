import { Layers } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/EmptyState';
import { Button } from '@/components/ui/button';
import { PlansForFloor } from '@/components/admin/floorPlans/PlansForFloor';
import { useFloors } from '@/hooks/useFloors';
import { extractApiError } from '@/lib/api';

export function FloorPlansTab({ venueId }: { venueId: string }) {
  const { data: floors, isLoading, isError, error, refetch } = useFloors(venueId);

  if (isLoading) {
    return (
      <div className="space-y-4">
        {Array.from({ length: 2 }).map((_, i) => (
          <Skeleton key={i} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <EmptyState
        icon={Layers}
        title="Couldn't load floors"
        description={extractApiError(error).message}
        action={
          <Button variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        }
      />
    );
  }

  if (!floors || floors.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title="Add a floor first"
        description="Floor plans are uploaded per floor. Create at least one floor before uploading a plan."
      />
    );
  }

  const sorted = [...floors].sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-col gap-4">
      {sorted.map((floor) => (
        <PlansForFloor key={floor.id} floor={floor} />
      ))}
    </div>
  );
}
