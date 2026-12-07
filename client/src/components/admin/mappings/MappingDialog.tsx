import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  destinationMappingCreateSchema,
  type DestinationMapping,
  type DestinationMappingCreateInput,
  type Location,
  locationTypes,
  eventPlaceTypes,
} from '@destinofy/shared';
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
import { useCreateMapping, useUpdateMapping } from '@/hooks/useMappings';
import { extractApiError } from '@/lib/api';
import { placeTypeLabel, useIsEventWorkspace } from '@/lib/placeTypes';

const SELECTABLE_TYPES = [
  'Department',
  'Doctor',
  'Service',
  'Room',
  'Restroom',
  'Other',
] as const satisfies readonly (typeof locationTypes)[number][];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  venueId: string;
  /** Existing mapping triggers edit mode. */
  mapping?: DestinationMapping | null;
  /** Locations available to point at — caller filters as appropriate. */
  locations: Location[];
}

export function MappingDialog({ open, onOpenChange, venueId, mapping, locations }: Props) {
  const isEdit = Boolean(mapping);
  const isEvent = useIsEventWorkspace();

  const form = useForm<DestinationMappingCreateInput>({
    resolver: zodResolver(destinationMappingCreateSchema),
    defaultValues: { keyword: '', locationId: '', type: isEvent ? 'Block' : 'Department' },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      keyword: mapping?.keyword ?? '',
      locationId: mapping?.locationId ?? locations[0]?.id ?? '',
      type: (mapping?.type as DestinationMappingCreateInput['type']) ?? (isEvent ? 'Block' : 'Department'),
    });
  }, [open, mapping, locations, form]);

  const createMutation = useCreateMapping(venueId);
  const updateMutation = useUpdateMapping(venueId);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (isEdit && mapping) {
        await updateMutation.mutateAsync({ id: mapping.id, input: values });
      } else {
        await createMutation.mutateAsync(values);
      }
      toast.success(isEdit ? 'Mapping updated' : 'Mapping created');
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
          <DialogTitle>{isEdit ? 'Edit mapping' : 'New mapping'}</DialogTitle>
          <DialogDescription>
            Map a keyword patients might type or speak ("cardio", "x-ray") to a real location.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mapping-keyword">Keyword</Label>
            <Input
              id="mapping-keyword"
              autoFocus
              placeholder="cardiology"
              {...form.register('keyword')}
            />
            {form.formState.errors.keyword && (
              <p className="text-xs text-destructive">{form.formState.errors.keyword.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mapping-location">Points to</Label>
            <select
              id="mapping-location"
              className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...form.register('locationId')}
            >
              {locations.length === 0 && <option value="">No locations available</option>}
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} · {loc.type}
                </option>
              ))}
            </select>
            {form.formState.errors.locationId && (
              <p className="text-xs text-destructive">
                {form.formState.errors.locationId.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mapping-type">Type</Label>
            <select
              id="mapping-type"
              className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...form.register('type')}
            >
              {(isEvent ? eventPlaceTypes : SELECTABLE_TYPES).map((t) => (
                <option key={t} value={t}>
                  {placeTypeLabel(t)}
                </option>
              ))}
            </select>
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
              disabled={submitting || locations.length === 0}
              className="gradient-teal text-primary-foreground"
            >
              {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create mapping'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
