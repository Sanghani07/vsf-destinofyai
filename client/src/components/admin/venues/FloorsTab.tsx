import { useMemo, useState } from 'react';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Floor } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { FloorDialog } from './FloorDialog';
import { useDeleteFloor, useFloors } from '@/hooks/useFloors';
import { extractApiError } from '@/lib/api';

export function FloorsTab({ venueId }: { venueId: string }) {
  const { data: floors, isLoading, isError, error, refetch } = useFloors(venueId);
  const deleteMutation = useDeleteFloor(venueId);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Floor | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Floor | null>(null);

  const sorted = useMemo(
    () => [...(floors ?? [])].sort((a, b) => a.order - b.order),
    [floors],
  );

  const nextOrder = useMemo(() => {
    if (sorted.length === 0) return 0;
    return Math.max(...sorted.map((f) => f.order)) + 1;
  }, [sorted]);

  const onCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const onEdit = (f: Floor) => {
    setEditing(f);
    setDialogOpen(true);
  };

  const onConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteMutation.mutateAsync(pendingDelete.id);
      toast.success(`"${pendingDelete.name}" removed`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">Floors</h2>
          <p className="text-sm text-muted-foreground">
            Add each level of the building. You'll attach floor plans next.
          </p>
        </div>
        <Button onClick={onCreate} className="gradient-teal text-primary-foreground">
          <Plus className="h-4 w-4" />
          New floor
        </Button>
      </div>

      {isLoading && <FloorListSkeleton />}

      {isError && (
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
      )}

      {!isLoading && !isError && sorted.length === 0 && (
        <EmptyState
          icon={Layers}
          title="No floors yet"
          description="Add at least one floor to start uploading floor plans."
          action={
            <Button onClick={onCreate} className="gradient-teal text-primary-foreground">
              <Plus className="h-4 w-4" />
              Add your first floor
            </Button>
          }
        />
      )}

      {!isLoading && sorted.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y">
              {sorted.map((floor) => (
                <li
                  key={floor.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-sm font-semibold text-accent-foreground">
                      {floor.order}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{floor.name}</span>
                        {floor.status === 'archived' && (
                          <Badge variant="outline">Archived</Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Order #{floor.order}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onEdit(floor)}
                      aria-label={`Edit ${floor.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setPendingDelete(floor)}
                      aria-label={`Delete ${floor.name}`}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <FloorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        venueId={venueId}
        floor={editing}
        nextOrder={nextOrder}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={pendingDelete ? `Delete "${pendingDelete.name}"?` : 'Delete floor'}
        description="All floor plans on this floor will be permanently deleted. This cannot be undone."
        confirmLabel="Delete floor"
        onConfirm={onConfirmDelete}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}

function FloorListSkeleton() {
  return (
    <Card>
      <CardContent className="divide-y p-0">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>
            <Skeleton className="h-8 w-16" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
