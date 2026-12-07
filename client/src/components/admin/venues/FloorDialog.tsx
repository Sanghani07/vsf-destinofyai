import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  floorCreateSchema,
  type FloorCreateInput,
  type Floor,
  type MapStyle,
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
import { useCreateFloor, useUpdateFloor } from '@/hooks/useFloors';
import { extractApiError } from '@/lib/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  venueId: string;
  /** When provided, the dialog is in edit mode. */
  floor?: Floor | null;
  /** Used to pre-fill `order` for new floors. */
  nextOrder?: number;
}

export function FloorDialog({ open, onOpenChange, venueId, floor, nextOrder = 0 }: Props) {
  const isEdit = Boolean(floor);

  const form = useForm<FloorCreateInput>({
    resolver: zodResolver(floorCreateSchema),
    defaultValues: { name: '', order: nextOrder, status: 'active', mapStyle: 'dark' },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      name: floor?.name ?? '',
      order: floor?.order ?? nextOrder,
      status: floor?.status ?? 'active',
      mapStyle: floor?.mapStyle ?? 'dark',
    });
  }, [open, floor, nextOrder, form]);

  const createMutation = useCreateFloor(venueId);
  const updateMutation = useUpdateFloor(venueId);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (isEdit && floor) {
        await updateMutation.mutateAsync({ id: floor.id, input: values });
      } else {
        await createMutation.mutateAsync(values);
      }
      toast.success(isEdit ? 'Floor updated' : 'Floor added');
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
          <DialogTitle>{isEdit ? 'Edit floor' : 'New floor'}</DialogTitle>
          <DialogDescription>
            Floors are listed in order — use 0 for ground / lobby, negative numbers for basements.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="floor-name">Name</Label>
            <Input
              id="floor-name"
              autoFocus
              placeholder="Ground Floor"
              {...form.register('name')}
            />
            {form.formState.errors.name && (
              <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="floor-order">Display order</Label>
            <Input
              id="floor-order"
              type="number"
              {...form.register('order', { valueAsNumber: true })}
            />
            {form.formState.errors.order && (
              <p className="text-xs text-destructive">{form.formState.errors.order.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Map display style</Label>
            <div className="flex gap-2">
              {(['dark', 'color'] as MapStyle[]).map((style) => {
                const active = form.watch('mapStyle') === style;
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => form.setValue('mapStyle', style)}
                    className={`flex-1 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                      active
                        ? 'border-teal-500 bg-teal-500/10 text-teal-400'
                        : 'border-slate-700 bg-transparent text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    {style === 'dark' ? 'Dark / B&W' : 'Full Color'}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">
              {form.watch('mapStyle') === 'color'
                ? 'Shows the uploaded map image as-is (good for colorful 3D floor plans).'
                : 'Applies a dark blue tint — best for 2D architectural blueprints.'}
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
              {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Add floor'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
