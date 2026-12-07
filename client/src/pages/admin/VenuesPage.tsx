import { useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/admin/PageHeader';
import { EmptyState } from '@/components/admin/EmptyState';
import { VenueCard } from '@/components/admin/venues/VenueCard';
import { VenueDialog } from '@/components/admin/venues/VenueDialog';
import { useVenuesList } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';

export function VenuesPage() {
  const [createOpen, setCreateOpen] = useState(false);
  const { data: venues, isLoading, isError, error, refetch } = useVenuesList();

  return (
    <>
      <PageHeader
        eyebrow="Venues"
        title="Your hospitals"
        description="Each venue groups its own floors, plans, locations and QR codes."
        actions={
          <Button onClick={() => setCreateOpen(true)} className="gradient-teal text-primary-foreground">
            <Plus className="h-4 w-4" />
            New venue
          </Button>
        }
      />

      {isLoading && <VenueGridSkeleton />}

      {isError && (
        <EmptyState
          icon={Building2}
          title="Couldn't load venues"
          description={extractApiError(error).message}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && venues && venues.length === 0 && (
        <EmptyState
          icon={Building2}
          title="No venues yet"
          description="Create your first venue to start adding floors, plans and QR codes."
          action={
            <Button onClick={() => setCreateOpen(true)} className="gradient-teal text-primary-foreground">
              <Plus className="h-4 w-4" />
              Create your first venue
            </Button>
          }
        />
      )}

      {!isLoading && !isError && venues && venues.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => (
            <VenueCard key={venue.id} venue={venue} />
          ))}
        </div>
      )}

      <VenueDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSaved={(v) => toast.message(`"${v.name}" is ready — add a floor next.`)}
      />
    </>
  );
}

function VenueGridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="rounded-xl border border-border/70 bg-card p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <Skeleton className="h-10 w-10 rounded-lg" />
            <Skeleton className="h-4 w-4" />
          </div>
          <Skeleton className="mt-4 h-5 w-2/3" />
          <Skeleton className="mt-2 h-3 w-full" />
          <Skeleton className="mt-1.5 h-3 w-1/2" />
          <Skeleton className="mt-4 h-5 w-24 rounded-full" />
        </div>
      ))}
    </div>
  );
}
