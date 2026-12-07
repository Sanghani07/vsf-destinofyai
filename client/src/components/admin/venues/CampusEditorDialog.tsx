import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Globe2, Loader2, Plus, Trash2 } from 'lucide-react';
import type { CampusFeature, CampusFeatureKind, Venue } from '@destinofy/shared';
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
import { useUpdateVenue } from '@/hooks/useVenues';
import { extractApiError } from '@/lib/api';
import { CAMPUS_KINDS, CAMPUS_KIND_ORDER, newCampusFeature } from '@/lib/campus';
import { offsetLatLng } from '@/lib/geo';
import { fetchRealCampus } from '@/lib/osmCampus';
import { HospitalMap, USES_GOOGLE_MAPS } from '@/components/maps/HospitalMap';

// Campus 3D: the buildings, temple, playground… around the hospital, drawn
// as 3D blocks on the patient map. Add a feature, drag its label to the
// real spot on the map, set its size / height / rotation, save.

export function CampusEditorDialog({
  venue,
  open,
  onOpenChange,
}: {
  venue: Venue;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useUpdateVenue(venue.id);
  const [features, setFeatures] = useState<CampusFeature[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFeatures(venue.campusFeatures ?? []);
    setSelectedId(null);
    // Keyed on open + venue id so a background refetch doesn't wipe edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, venue.id]);

  const center = venue.lat != null && venue.lng != null ? { lat: venue.lat, lng: venue.lng } : null;
  const selected = features.find((f) => f.id === selectedId) ?? null;

  const patch = (id: string, change: Partial<CampusFeature>) =>
    setFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, ...change } : f)));

  // Dragging moves a real outline along with its centre.
  const move = (id: string, lat: number, lng: number) =>
    setFeatures((fs) =>
      fs.map((f) => {
        if (f.id !== id) return f;
        const [dLat, dLng] = [lat - f.lat, lng - f.lng];
        return { ...f, lat, lng, ...(f.outline ? { outline: f.outline.map(([x, y]) => [x + dLng, y + dLat] as [number, number]) } : {}) };
      }),
    );

  const add = (kind: CampusFeatureKind) => {
    if (!center) return;
    // Fan new features out around the hospital so they don't stack.
    const n = features.length;
    const angle = (n * 67 * Math.PI) / 180;
    const r = 60 + 15 * Math.floor(n / 5);
    const at = offsetLatLng(center.lat, center.lng, r * Math.sin(angle), r * Math.cos(angle));
    const f = newCampusFeature(kind, at);
    setFeatures((fs) => [...fs, f]);
    setSelectedId(f.id);
  };

  // Real temples, parks, grounds, parking and named buildings from
  // OpenStreetMap. Re-importing updates earlier imports (stable osm_ ids)
  // and never touches hand-placed features.
  const importReal = async () => {
    if (!center) return;
    setImporting(true);
    try {
      const real = await fetchRealCampus(center);
      if (real.length === 0) {
        toast.info('OpenStreetMap has no mapped places around this location yet.');
        return;
      }
      setFeatures((fs) => {
        const byId = new Map(fs.map((f) => [f.id, f]));
        for (const r of real) byId.set(r.id, r);
        return [...byId.values()];
      });
      toast.success(`Imported ${real.length} real places — review them, then Save campus.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not reach OpenStreetMap');
    } finally {
      setImporting(false);
    }
  };

  const remove = (id: string) => {
    setFeatures((fs) => fs.filter((f) => f.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const save = async () => {
    try {
      await update.mutateAsync({
        campusFeatures: features.map((f) => ({
          ...f,
          name: f.name.trim(),
          rotationDeg: ((Math.round(f.rotationDeg) % 360) + 360) % 360,
        })),
      });
      toast.success('Campus saved — patients see it in 3D on the map.');
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-6xl">
        <DialogHeader>
          <DialogTitle>Campus 3D</DialogTitle>
          <DialogDescription>
            Add the buildings, temple, playground and other places around the hospital.{' '}
            {USES_GOOGLE_MAPS ? 'Drag a label on the map to its real spot' : 'Click a label to select it'}, set its
            size and height, then save. Use the 3D button on the map to preview.
          </DialogDescription>
        </DialogHeader>

        {!center ? (
          <div className="rounded-lg border bg-secondary/40 p-4 text-sm">
            Set the venue's <strong>Google Maps location</strong> first (Edit venue), so the map knows where the
            hospital is.
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" className="h-7 text-xs" onClick={() => void importReal()} disabled={importing}>
                  {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Globe2 className="h-3 w-3" />}
                  Import real places
                </Button>
                {CAMPUS_KIND_ORDER.map((kind) => (
                  <Button key={kind} variant="outline" size="sm" className="h-7 text-xs" onClick={() => add(kind)}>
                    <Plus className="h-3 w-3" />
                    {CAMPUS_KINDS[kind].emoji} {CAMPUS_KINDS[kind].label}
                  </Button>
                ))}
              </div>
              <HospitalMap
                center={center}
                campus={features}
                editableCampus
                vector
                selectedCampusId={selectedId}
                onCampusSelect={setSelectedId}
                onCampusMove={(id, lat, lng) => {
                  move(id, lat, lng);
                  setSelectedId(id);
                }}
                height={500}
              />
            </div>

            <div className="flex max-h-[560px] flex-col gap-3 overflow-y-auto">
              {selected ? (
                <FeatureForm feature={selected} onChange={(c) => patch(selected.id, c)} onDelete={() => remove(selected.id)} />
              ) : (
                <p className="rounded-lg border bg-secondary/40 p-3 text-xs text-muted-foreground">
                  Add a feature above, or click one in the list or on the map to edit it.
                </p>
              )}

              <div>
                <p className="mb-1.5 text-xs font-medium">On the map ({features.length})</p>
                <ul className="flex flex-col gap-1">
                  {features.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(f.id)}
                        className={`w-full truncate rounded-md border px-2 py-1.5 text-left text-xs ${
                          f.id === selectedId ? 'border-primary bg-primary/10' : 'hover:bg-secondary'
                        }`}
                      >
                        {CAMPUS_KINDS[f.kind]?.emoji} {f.name || CAMPUS_KINDS[f.kind]?.label}
                        <span className="ml-1 text-muted-foreground">
                          · {f.widthM}×{f.depthM} m · {f.heightM} m high
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        <p className="-mb-2 text-[11px] text-muted-foreground">
          Real places: © OpenStreetMap contributors (ODbL).
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!center || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save campus'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FeatureForm({
  feature: f,
  onChange,
  onDelete,
}: {
  feature: CampusFeature;
  onChange: (change: Partial<CampusFeature>) => void;
  onDelete: () => void;
}) {
  const k = CAMPUS_KINDS[f.kind];
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-3">
      <div className="space-y-1">
        <Label className="text-xs">Name</Label>
        <Input value={f.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} className="h-8 text-sm" />
      </div>
      <div className="space-y-1">
        <Label className="text-xs">Type</Label>
        <select
          value={f.kind}
          onChange={(e) => {
            const kind = e.target.value as CampusFeatureKind;
            // Flat areas (playground, parking…) get their own sensible height.
            onChange({ kind, heightM: CAMPUS_KINDS[kind].flat !== k.flat ? CAMPUS_KINDS[kind].heightM : f.heightM });
          }}
          className="h-8 w-full rounded-md border bg-background px-2 text-sm"
        >
          {CAMPUS_KIND_ORDER.map((kind) => (
            <option key={kind} value={kind}>
              {CAMPUS_KINDS[kind].emoji} {CAMPUS_KINDS[kind].label}
            </option>
          ))}
        </select>
      </div>
      {f.outline && (
        <p className="rounded-md bg-secondary/60 p-2 text-[11px] text-muted-foreground">
          Real outline from OpenStreetMap. Changing width, depth or rotation replaces it with a rectangle.
        </p>
      )}
      <NumberRow label="Width (m)" value={f.widthM} min={1} max={500} step={1} onChange={(v) => onChange({ widthM: v, outline: undefined })} />
      <NumberRow label="Depth (m)" value={f.depthM} min={1} max={500} step={1} onChange={(v) => onChange({ depthM: v, outline: undefined })} />
      <NumberRow label="Height (m)" value={f.heightM} min={0} max={200} step={0.5} onChange={(v) => onChange({ heightM: v })} />
      <NumberRow label="Rotation (°)" value={f.rotationDeg} min={0} max={359} step={1} onChange={(v) => onChange({ rotationDeg: v, outline: undefined })} />
      <Button variant="outline" size="sm" className="text-destructive" onClick={onDelete}>
        <Trash2 className="h-3.5 w-3.5" />
        Remove
      </Button>
    </div>
  );
}

function NumberRow({
  label, value, min, max, step, onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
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
      </div>
    </div>
  );
}
