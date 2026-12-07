import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { Location } from '@destinofy/shared';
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
import { useCreateQrCode } from '@/hooks/useQrCodes';
import { extractApiError } from '@/lib/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  venueId: string;
  /** Locations on this venue, used to populate the dropdown. */
  locations: Location[];
  /** Location ids that already have at least one QR (greyed out in dropdown). */
  alreadyTagged: Set<string>;
}

export function CreateQrDialog({
  open,
  onOpenChange,
  venueId,
  locations,
  alreadyTagged,
}: Props) {
  const [locationId, setLocationId] = useState('');
  const [label, setLabel] = useState('');
  const create = useCreateQrCode(venueId);

  const sortedLocations = useMemo(
    () => [...locations].sort((a, b) => a.name.localeCompare(b.name)),
    [locations],
  );

  // Default to the first un-tagged location whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    const firstUntagged = sortedLocations.find((l) => !alreadyTagged.has(l.id));
    setLocationId(firstUntagged?.id ?? sortedLocations[0]?.id ?? '');
    setLabel('');
  }, [open, sortedLocations, alreadyTagged]);

  const onSubmit = async () => {
    if (!locationId) {
      toast.error('Pick a location first.');
      return;
    }
    try {
      await create.mutateAsync({
        locationId,
        ...(label.trim() ? { label: label.trim() } : {}),
      });
      toast.success('QR generated — print and stick it at the entrance.');
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Generate QR code</DialogTitle>
          <DialogDescription>
            Pick a location — the QR will route patients to it as their starting point.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qr-location">Location</Label>
            <select
              id="qr-location"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {sortedLocations.length === 0 && (
                <option value="">No locations available</option>
              )}
              {sortedLocations.map((l) => {
                const tagged = alreadyTagged.has(l.id);
                return (
                  <option key={l.id} value={l.id}>
                    {l.name} · {l.type}
                    {tagged ? ' (already has QR)' : ''}
                  </option>
                );
              })}
            </select>
            <p className="text-xs text-muted-foreground">
              Entrances and lobbies make the best QR targets.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="qr-label">Label (optional)</Label>
            <Input
              id="qr-label"
              placeholder="Main Gate · Reception · OPD entrance"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Shown above the QR — defaults to the location's name.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={create.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={onSubmit}
            disabled={create.isPending || !locationId || sortedLocations.length === 0}
            className="gradient-teal text-primary-foreground"
          >
            {create.isPending ? 'Generating…' : 'Generate QR'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
