import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import type { Venue } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useCreateVenue, useUpdateVenue } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';

const formSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(120),
  address: z.string().max(500).default(''),
  entryPointsText: z.string().max(2000).default(''),
  locationText: z
    .string()
    .max(2000)
    .default('')
    .refine((s) => !s.trim() || parseLatLng(s) !== null, {
      message: 'Use "lat, lng" (e.g. 22.28836, 73.36547) or paste a Google Maps link',
    }),
});
type FormValues = z.infer<typeof formSchema>;

// Accepts "22.28836, 73.36547" or a Google Maps link containing
// "@lat,lng", "q=lat,lng", "ll=lat,lng" or "!3dlat!4dlng".
export function parseLatLng(text: string): { lat: number; lng: number } | null {
  const s = decodeURIComponent(text.trim());
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|ll|query|center|cbll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/,
    /^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

function parseEntryPoints(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When provided, the dialog is in edit mode for this venue. */
  venue?: Venue | null;
  /** Called with the created/updated venue after a successful save. */
  onSaved?: (venue: Venue) => void;
}

export function VenueDialog({ open, onOpenChange, venue, onSaved }: Props) {
  const isEdit = Boolean(venue);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', address: '', entryPointsText: '', locationText: '' },
  });

  // Reset form whenever the dialog opens or the venue prop changes.
  useEffect(() => {
    if (!open) return;
    form.reset({
      name: venue?.name ?? '',
      address: venue?.address ?? '',
      entryPointsText: (venue?.entryPoints ?? []).join('\n'),
      locationText: venue?.lat != null && venue?.lng != null ? `${venue.lat}, ${venue.lng}` : '',
    });
  }, [open, venue, form]);

  const createMutation = useCreateVenue();
  const updateMutation = useUpdateVenue(venue?.id ?? '');

  const onSubmit = form.handleSubmit(async (values) => {
    const payload = {
      name: values.name.trim(),
      address: values.address.trim(),
      entryPoints: parseEntryPoints(values.entryPointsText),
      lat: parseLatLng(values.locationText)?.lat ?? null,
      lng: parseLatLng(values.locationText)?.lng ?? null,
    };

    try {
      const saved = isEdit
        ? await updateMutation.mutateAsync(payload)
        : await createMutation.mutateAsync(payload);
      toast.success(isEdit ? 'Venue updated' : 'Venue created');
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const submitting = createMutation.isPending || updateMutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit venue' : 'New venue'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update the hospital details. Floors and floor plans stay attached.'
              : 'Create a venue for your hospital. You can add floors and upload plans next.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="venue-name">Hospital / venue name</Label>
            <Input
              id="venue-name"
              autoFocus
              placeholder="City General Hospital"
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="venue-address">Address</Label>
            <Textarea
              id="venue-address"
              rows={2}
              placeholder="123 Healthcare Ave, Medical District"
              {...form.register('address')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="venue-location">Google Maps location</Label>
            <Input
              id="venue-location"
              placeholder="22.28836, 73.36547  — or paste a Google Maps link"
              {...form.register('locationText')}
            />
            {form.formState.errors.locationText ? (
              <p className="text-xs text-destructive">{form.formState.errors.locationText.message}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Shown to patients as the outdoor map, satellite and 360° street view.
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="venue-entry-points">Entry points</Label>
            <Textarea
              id="venue-entry-points"
              rows={3}
              placeholder={'Main Gate\nEmergency Entrance\nStaff Entrance'}
              {...form.register('entryPointsText')}
            />
            <p className="text-xs text-muted-foreground">
              One per line — used as starting points when patients scan a QR.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="gradient-teal text-primary-foreground"
            >
              {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create venue'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
