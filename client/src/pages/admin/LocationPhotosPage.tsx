import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, ImagePlus, Loader2, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Location } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/EmptyState';
import {
  useLocationsByVenue,
  useRemoveLocationPhoto,
  useUploadLocationPhoto,
} from '@/hooks/useLocations';
import { useVenue } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';

const PHOTO_ELIGIBLE = new Set([
  'Room', 'Department', 'Service', 'Doctor',
  'Entrance', 'Lift', 'Stairs', 'Ramp', 'Restroom', 'Other',
  'Circle', 'Checkpoint', 'Block', 'Ground', 'Gate', 'Office', 'Classroom',
]);

export function LocationPhotosPage() {
  const { id: venueId } = useParams<{ id: string }>();
  const { data: venue } = useVenue(venueId);
  const { data: allLocations, isLoading } = useLocationsByVenue(venueId);
  const [search, setSearch] = useState('');

  if (!venueId) return null;

  const locations = (allLocations ?? [])
    .filter((l) => PHOTO_ELIGIBLE.has(l.type))
    .filter((l) => !search.trim() || l.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 text-muted-foreground">
        <Link to={`/admin/venues/${venueId}`}>
          <ArrowLeft className="h-4 w-4" />
          Back to venue
        </Link>
      </Button>

      <header className="flex flex-col gap-3 pb-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {venue?.name ?? 'Venue'} · Room photos
          </span>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Room photos</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Upload up to 5 reference photos per room. Patients see these before they set off so
            they can recognise the destination when they arrive.
          </p>
        </div>
      </header>

      <div className="relative mb-6 max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Search rooms…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {isLoading && <GridSkeleton />}

      {!isLoading && locations.length === 0 && (
        <EmptyState
          icon={Camera}
          title={search.trim() ? 'No rooms match your search' : 'No locations yet'}
          description={
            search.trim()
              ? 'Try a different name.'
              : 'Add rooms in the graph editor first, then come back here to upload photos.'
          }
          action={
            !search.trim() ? (
              <Button asChild variant="outline">
                <Link to={`/admin/venues/${venueId}/graph`}>Open graph editor</Link>
              </Button>
            ) : undefined
          }
        />
      )}

      {!isLoading && locations.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {locations.map((loc) => (
            <PhotoCard key={loc.id} location={loc} venueId={venueId} />
          ))}
        </div>
      )}
    </>
  );
}

function PhotoCard({ location, venueId }: { location: Location; venueId: string }) {
  const [progress, setProgress] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const uploadPhoto = useUploadLocationPhoto(venueId);
  const removePhoto = useRemoveLocationPhoto(venueId);

  const photos = location.photos ?? [];

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file.');
      return;
    }
    try {
      setProgress(0);
      await uploadPhoto.mutateAsync({ location, file, onProgress: setProgress });
      toast.success('Photo added');
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setProgress(null);
    }
  };

  const onRemove = async (publicId: string) => {
    try {
      await removePhoto.mutateAsync({ location, publicId });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <Card>
      <CardContent className="p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium leading-tight">{location.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{photos.length} / 5 photos</p>
          </div>
          <Badge variant="outline" className="shrink-0 text-[11px]">
            {location.type}
          </Badge>
        </div>

        {photos.length > 0 && (
          <div className="mb-3 grid grid-cols-3 gap-1.5">
            {photos.map((p) => (
              <div
                key={p.publicId}
                className="group relative h-[72px] overflow-hidden rounded-lg border border-input bg-secondary/40"
              >
                <img src={p.fileUrl} alt="" className="h-full w-full object-cover" />
                <button
                  onClick={() => onRemove(p.publicId)}
                  disabled={removePhoto.isPending}
                  className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100"
                  aria-label="Remove photo"
                >
                  <X className="h-5 w-5 text-white" />
                </button>
              </div>
            ))}
          </div>
        )}

        {progress !== null && (
          <div className="mb-2 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full rounded-full bg-teal-500 transition-all duration-150"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}

        {photos.length < 5 && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onPickFile}
            />
            <Button
              size="sm"
              variant="outline"
              className="w-full"
              onClick={() => inputRef.current?.click()}
              disabled={progress !== null}
            >
              {progress !== null ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Uploading {progress}%
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" />
                  Add Photo
                </>
              )}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Card key={i}>
          <CardContent className="p-4">
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-16" />
              </div>
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
            <Skeleton className="h-9 w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
