import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, QrCode, ScanLine } from 'lucide-react';
import { toast } from 'sonner';
import type { Floor, Location } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { QrCard } from './QrCard';
import { CreateQrDialog } from './CreateQrDialog';
import { useDeleteQrCode, useQrCodesByVenue } from '@/hooks/useQrCodes';
import { useLocationsByVenue } from '@/hooks/useLocations';
import { useFloors } from '@/hooks/useFloors';
import { extractApiError } from '@/lib/api';
import type { QrCodeRecord } from '@/lib/api/qrCodes';

export function QrCodesTab({ venueId }: { venueId: string }) {
  const { data: qrCodes, isLoading, isError, error, refetch } = useQrCodesByVenue(venueId);
  const { data: locations } = useLocationsByVenue(venueId);
  const { data: floors } = useFloors(venueId);
  const deleteMutation = useDeleteQrCode(venueId);

  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<QrCodeRecord | null>(null);

  const locationsById = useMemo(() => {
    const m = new Map<string, Location>();
    for (const loc of locations ?? []) m.set(loc.id, loc);
    return m;
  }, [locations]);

  const floorsById = useMemo(() => {
    const m = new Map<string, Floor>();
    for (const f of floors ?? []) m.set(f.id, f);
    return m;
  }, [floors]);

  const taggedLocationIds = useMemo(() => {
    const s = new Set<string>();
    for (const qr of qrCodes ?? []) s.add(qr.locationId);
    return s;
  }, [qrCodes]);

  const noLocations = (locations?.length ?? 0) === 0;

  const onConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteMutation.mutateAsync(pendingDelete.id);
      toast.success('QR removed');
      setPendingDelete(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">QR codes</h2>
          <p className="text-sm text-muted-foreground">
            Print these and stick them at entrances or wayfinding points. Patients scan to set
            their starting location.
          </p>
        </div>
        <Button
          onClick={() => setCreateOpen(true)}
          disabled={noLocations}
          className="gradient-teal text-primary-foreground"
        >
          <Plus className="h-4 w-4" />
          Generate QR
        </Button>
      </div>

      {noLocations && !isLoading && (
        <EmptyState
          icon={QrCode}
          title="Add locations first"
          description="QR codes point at real locations — create some in the graph editor before generating QRs."
          action={
            <Button asChild variant="outline">
              <Link to={`/admin/venues/${venueId}/graph`}>Open graph editor</Link>
            </Button>
          }
        />
      )}

      {isLoading && <GridSkeleton />}

      {isError && (
        <EmptyState
          icon={QrCode}
          title="Couldn't load QR codes"
          description={extractApiError(error).message}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && !noLocations && qrCodes && qrCodes.length === 0 && (
        <EmptyState
          icon={ScanLine}
          title="No QR codes yet"
          description="Generate one for your main entrance to get started — this is what patients scan."
          action={
            <Button
              onClick={() => setCreateOpen(true)}
              className="gradient-teal text-primary-foreground"
            >
              <Plus className="h-4 w-4" />
              Generate first QR
            </Button>
          }
        />
      )}

      {!isLoading && qrCodes && qrCodes.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {qrCodes.map((qr) => {
            const loc = locationsById.get(qr.locationId);
            const floor = floorsById.get(qr.floorId);
            return (
              <QrCard
                key={qr.id}
                qr={qr}
                locationName={loc?.name}
                floorName={floor?.name}
                onDelete={() => setPendingDelete(qr)}
                isDeleting={deleteMutation.isPending && pendingDelete?.id === qr.id}
              />
            );
          })}
        </div>
      )}

      <CreateQrDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        venueId={venueId}
        locations={locations ?? []}
        alreadyTagged={taggedLocationIds}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={pendingDelete ? `Delete this QR code?` : 'Delete QR code'}
        description="The printed QR will stop working immediately. The location itself isn't affected."
        confirmLabel="Delete QR"
        onConfirm={onConfirmDelete}
        isLoading={deleteMutation.isPending}
      />
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="rounded-xl border bg-card p-4 shadow-soft">
          <Skeleton className="aspect-square w-full rounded-xl" />
          <Skeleton className="mt-3 h-4 w-2/3" />
          <Skeleton className="mt-2 h-3 w-1/2" />
          <div className="mt-3 flex gap-2">
            <Skeleton className="h-8 flex-1" />
            <Skeleton className="h-8 flex-1" />
          </div>
        </div>
      ))}
    </div>
  );
}
