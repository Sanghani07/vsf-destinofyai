import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import type { FloorPlan } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { useUpdateFloorPlanMeta } from '@/hooks/useFloorPlans';
import { useVenue } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';
import { assetUrl } from '@/lib/assetUrl';
import { HospitalMap, USES_GOOGLE_MAPS } from '@/components/maps/HospitalMap';

// Lays the floor plan over the building on the satellite map: drag to move,
// sliders for size and rotation. Saves the plan's centre (geoLat/geoLng),
// whole-image size (widthMeters/heightMeters) and compass heading
// (planUpHeadingDeg) — the same scale and north the graph editor and live
// tracking use, so aligning it here also makes those accurate.

const DEFAULT_WIDTH_M = 60;

export function PlaceOnMapDialog({
  plan,
  open,
  onOpenChange,
}: {
  plan: FloorPlan;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const venue = useVenue(plan.venueId).data;
  const updateMeta = useUpdateFloorPlanMeta(plan.floorId);
  const url = assetUrl(plan.fileUrl);

  // Image proportions, so changing the width keeps the plan undistorted.
  const [aspect, setAspect] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    const img = new Image();
    img.onload = () => img.naturalWidth > 0 && setAspect(img.naturalHeight / img.naturalWidth);
    img.src = url;
  }, [open, url]);

  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [widthM, setWidthM] = useState(DEFAULT_WIDTH_M);
  const [headingDeg, setHeadingDeg] = useState(0);
  const [opacity, setOpacity] = useState(0.7);

  // Start from the saved placement, else the venue pin. Keyed on the plan id
  // (not the object) so a background refetch doesn't wipe unsaved dragging.
  useEffect(() => {
    if (!open) return;
    setLat(plan.geoLat ?? venue?.lat ?? null);
    setLng(plan.geoLng ?? venue?.lng ?? null);
    setWidthM(plan.widthMeters ?? DEFAULT_WIDTH_M);
    setHeadingDeg(plan.planUpHeadingDeg ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan.id, venue?.lat, venue?.lng]);

  const heightM = aspect
    ? Math.round(widthM * aspect * 100) / 100
    : plan.heightMeters ?? Math.round(widthM * 0.75 * 100) / 100;

  const placement = useMemo(
    () => (lat != null && lng != null ? { url, lat, lng, widthM, heightM, headingDeg } : null),
    [url, lat, lng, widthM, heightM, headingDeg],
  );

  const save = async () => {
    if (lat == null || lng == null) return;
    try {
      await updateMeta.mutateAsync({
        id: plan.id,
        input: {
          geoLat: lat,
          geoLng: lng,
          widthMeters: widthM,
          heightMeters: heightM,
          planUpHeadingDeg: ((Math.round(headingDeg) % 360) + 360) % 360,
        },
      });
      toast.success('Floor plan placed on the map — patients now see it there.');
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Place floor plan on the map</DialogTitle>
          <DialogDescription>
            {USES_GOOGLE_MAPS
              ? 'Drag the plan over the hospital on the map, then adjust size and rotation until the walls line up (switch to Satellite to see the roof).'
              : 'Drag the green handle to move the plan over the building, then adjust size and rotation until the walls line up with the satellite photo.'}
          </DialogDescription>
        </DialogHeader>

        {lat == null || lng == null ? (
          <div className="rounded-lg border bg-secondary/40 p-4 text-sm">
            Set the venue's <strong>Google Maps location</strong> first (Venues → Edit), so the map
            knows where the hospital is.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <HospitalMap
              center={{ lat, lng }}
              plan={placement}
              editable
              planOpacity={opacity}
              onMove={(la, ln) => {
                setLat(la);
                setLng(ln);
              }}
              height={460}
            />
            <div className="flex flex-col gap-4">
              <Slider
                label="Width of whole image"
                value={widthM}
                unit="m"
                min={5}
                max={400}
                step={0.5}
                onChange={setWidthM}
              />
              <p className="-mt-3 text-[11px] text-muted-foreground">Height follows the image: {heightM} m</p>
              <Slider
                label="Rotation (plan's top faces)"
                value={headingDeg}
                unit="°"
                min={0}
                max={359}
                step={1}
                onChange={setHeadingDeg}
              />
              <Slider
                label="Plan opacity"
                value={Math.round(opacity * 100)}
                unit="%"
                min={20}
                max={100}
                step={5}
                onChange={(v) => setOpacity(v / 100)}
              />
              <p className="text-[11px] text-muted-foreground">
                Tip: lower the opacity to see the building's roof through the plan, then match the
                outer walls.
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            disabled={lat == null || updateMeta.isPending}
          >
            {updateMeta.isPending ? 'Saving…' : 'Save placement'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Slider({
  label, value, unit, min, max, step, onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1 accent-teal-500"
        />
        <Input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
          }}
          className="h-7 w-20 text-xs"
        />
        <span className="w-4 text-xs text-muted-foreground">{unit}</span>
      </div>
    </div>
  );
}
