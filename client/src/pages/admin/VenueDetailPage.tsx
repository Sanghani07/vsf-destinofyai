import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  Box,
  Camera,
  ListTree,
  MapPin,
  Network,
  Pencil,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { VenueDialog } from '@/components/admin/venues/VenueDialog';
import { CampusEditorDialog } from '@/components/admin/venues/CampusEditorDialog';
import { FloorsTab } from '@/components/admin/venues/FloorsTab';
import { FloorPlansTab } from '@/components/admin/venues/FloorPlansTab';
import { QrCodesTab } from '@/components/admin/qrCodes/QrCodesTab';
import { useDeleteVenue, useVenue } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';

export function VenueDetailPage() {
  const params = useParams<{ id: string }>();
  const navigate = useNavigate();
  const venueId = params.id;

  const { data: venue, isLoading, isError, error, refetch } = useVenue(venueId);
  const deleteMutation = useDeleteVenue();

  const [editOpen, setEditOpen] = useState(false);
  const [campusOpen, setCampusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  if (!venueId) return null;

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(venueId);
      toast.success('Venue removed');
      navigate('/admin/venues', { replace: true });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 text-muted-foreground">
        <Link to="/admin/venues">
          <ArrowLeft className="h-4 w-4" />
          All venues
        </Link>
      </Button>

      {isLoading && <DetailSkeleton />}

      {isError && (
        <EmptyState
          icon={Building2}
          title="Couldn't load this venue"
          description={extractApiError(error).message}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && venue && (
        <>
          <header className="flex flex-col gap-3 pb-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Venue
              </span>
              <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
                {venue.name}
              </h1>
              {venue.address && (
                <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5" />
                  {venue.address}
                </p>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to={`/admin/venues/${venue.id}/graph`}>
                  <Network className="h-4 w-4" />
                  Graph editor
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to={`/admin/venues/${venue.id}/mappings`}>
                  <ListTree className="h-4 w-4" />
                  Mappings
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm">
                <Link to={`/admin/venues/${venue.id}/photos`}>
                  <Camera className="h-4 w-4" />
                  Room photos
                </Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCampusOpen(true)}>
                <Box className="h-4 w-4" />
                Campus 3D
              </Button>
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" />
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeleteOpen(true)}
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </Button>
            </div>
          </header>

          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="floors">Floors</TabsTrigger>
              <TabsTrigger value="floor-plans">Floor plans</TabsTrigger>
              <TabsTrigger value="qr-codes">QR codes</TabsTrigger>
            </TabsList>

            <TabsContent value="overview">
              <Card>
                <CardContent className="grid gap-6 p-6 md:grid-cols-2">
                  <DetailField label="Hospital name" value={venue.name} />
                  <DetailField label="Address" value={venue.address || '—'} />
                  <div className="md:col-span-2">
                    <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      Entry points
                    </span>
                    {venue.entryPoints.length === 0 ? (
                      <p className="mt-2 text-sm text-muted-foreground">
                        No entry points yet.{' '}
                        <button
                          onClick={() => setEditOpen(true)}
                          className="font-medium text-primary hover:underline"
                        >
                          Add some
                        </button>
                      </p>
                    ) : (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {venue.entryPoints.map((p) => (
                          <li key={p}>
                            <Badge variant="outline">{p}</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="floors">
              <FloorsTab venueId={venue.id} />
            </TabsContent>

            <TabsContent value="floor-plans">
              <FloorPlansTab venueId={venue.id} />
            </TabsContent>

            <TabsContent value="qr-codes">
              <QrCodesTab venueId={venue.id} />
            </TabsContent>
          </Tabs>

          <VenueDialog open={editOpen} onOpenChange={setEditOpen} venue={venue} />
          <CampusEditorDialog open={campusOpen} onOpenChange={setCampusOpen} venue={venue} />

          <ConfirmDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            title={`Delete "${venue.name}"?`}
            description="All floors and floor plans for this venue will be permanently deleted. This cannot be undone."
            confirmLabel="Delete venue"
            onConfirm={handleDelete}
            isLoading={deleteMutation.isPending}
          />
        </>
      )}
    </>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <p className="mt-1.5 text-sm">{value}</p>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <>
      <div className="space-y-3 pb-6">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96" />
      </div>
      <Skeleton className="h-10 w-72 rounded-lg" />
      <Card className="mt-6">
        <CardContent className="grid gap-6 p-6 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
