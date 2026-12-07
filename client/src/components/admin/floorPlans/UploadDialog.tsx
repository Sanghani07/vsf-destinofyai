import { useEffect, useRef, useState } from 'react';
import { FileText, ImagePlus, Link2, Loader2, Map as MapIcon, UploadCloud } from 'lucide-react';
import { toast } from 'sonner';
import type { Floor } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { extractApiError } from '@/lib/api';
import { uploadToCloudinary } from '@/lib/cloudinary-upload';
import { useFloorPlanFromMapLink, useRegisterFloorPlan } from '@/hooks/useFloorPlans';
import type { MapLinkStyle } from '@/lib/api/floorPlans';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf';
const MAX_BYTES = 25 * 1024 * 1024;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  floor: Floor | null;
}

type Phase = 'idle' | 'uploading' | 'registering';
type Source = 'file' | 'link';

// Area shown around the link's location. "Auto" = what the link's zoom showed.
const AREA_OPTIONS = [
  { value: 0, label: 'Auto' },
  { value: 300, label: '300 m' },
  { value: 600, label: '600 m' },
  { value: 1000, label: '1 km' },
  { value: 1500, label: '1.5 km' },
] as const;

export function UploadDialog({ open, onOpenChange, floor }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');

  const registerMutation = useRegisterFloorPlan(floor?.id ?? '');
  const fromLink = useFloorPlanFromMapLink(floor?.id ?? '');
  const [source, setSource] = useState<Source>('file');
  const [link, setLink] = useState('');
  const [mapStyle, setMapStyle] = useState<MapLinkStyle>('drawn');
  const [area, setArea] = useState<number>(0);
  const [autoBuild, setAutoBuild] = useState(true);

  // Reset on open/close
  useEffect(() => {
    if (open) {
      setSource('file');
      setLink('');
      setFile(null);
      setPreviewUrl(null);
      setProgress(0);
      setPhase('idle');
    }
  }, [open]);

  // Manage object URL lifecycle for image preview (not needed for PDFs).
  useEffect(() => {
    if (!file || file.type === 'application/pdf') {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const validateAndSet = (f: File) => {
    if (!ACCEPT.split(',').includes(f.type)) {
      toast.error('Use a PNG, JPG, WebP or PDF file.');
      return;
    }
    if (f.size > MAX_BYTES) {
      toast.error('File is over 25MB. Compress and try again.');
      return;
    }
    setFile(f);
  };

  const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) validateAndSet(dropped);
  };

  const handleUpload = async () => {
    if (!file || !floor) return;
    try {
      setPhase('uploading');
      setProgress(0);
      const asset = await uploadToCloudinary(floor.id, file, setProgress);
      setPhase('registering');
      await registerMutation.mutateAsync({
        publicId: asset.publicId,
        fileUrl: asset.fileUrl,
        fileName: asset.fileName,
      });
      toast.success(
        'Floor plan uploaded — AI is extracting rooms now. This usually takes 20–40 seconds.',
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
      setPhase('idle');
    }
  };

  const handleFromLink = async () => {
    if (!floor || !link.trim()) return;
    try {
      const { auto } = await fromLink.mutateAsync({
        link: link.trim(),
        style: mapStyle,
        areaMeters: area || undefined,
        autoBuild,
      });
      if (auto?.skipped) {
        toast.success('Map added as the floor plan.', { description: auto.skipped });
      } else if (auto) {
        const missed = auto.notConnected?.length ?? 0;
        toast.success(
          `Map added with ${auto.places} places, ${auto.paths} path segments and ${auto.qrCodes} QR codes.`,
          {
            description:
              (missed
                ? `Not connected to a path (place them by hand): ${auto.notConnected!.join(', ')}. `
                : '') +
              'Review names and paths in the graph editor; QR codes are in the QR codes tab.',
            duration: 10_000,
          },
        );
      } else {
        toast.success(
          'Map added as the floor plan, already placed on the map. Open the graph editor to draw paths and name places.',
        );
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const submitting = phase !== 'idle' || fromLink.isPending;

  return (
    <Dialog open={open} onOpenChange={(o) => !submitting && onOpenChange(o)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload floor plan{floor ? ` · ${floor.name}` : ''}</DialogTitle>
          <DialogDescription>
            {source === 'file'
              ? 'PNG, JPG, WebP or PDF up to 25MB. Page 1 of a PDF is used as the floor plan background. AI will extract rooms after upload.'
              : 'Paste a Google Maps link. A map of that area becomes the floor plan, placed at its real size — then draw paths and name places on it.'}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-2 gap-1 rounded-lg bg-secondary p-1" role="tablist">
          {(
            [
              ['file', 'Upload file', UploadCloud],
              ['link', 'Google Maps link', Link2],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={source === key}
              disabled={submitting}
              onClick={() => setSource(key)}
              className={cn(
                'flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                source === key
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {source === 'link' && (
          <div className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="map-link">Google Maps link</Label>
              <Input
                id="map-link"
                placeholder="https://maps.app.goo.gl/…  or  https://www.google.com/maps/@22.28,73.36,17z"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                disabled={submitting}
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                In Google Maps, open the place (or move the map over the area) and copy the link
                from Share or the address bar. The centre of the link becomes the centre of the
                plan. Drawn 3D draws the buildings, temple, grounds and trees with names; street map
                and satellite use map images.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Map style</Label>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1">
                  {(['drawn', 'street', 'satellite'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={submitting}
                      onClick={() => setMapStyle(st)}
                      className={cn(
                        'rounded-md px-2 py-1 text-sm transition-colors',
                        mapStyle === st
                          ? 'bg-background font-medium shadow-sm'
                          : 'text-muted-foreground',
                      )}
                    >
                      {st === 'drawn' ? 'Drawn 3D' : st === 'street' ? 'Street map' : 'Satellite'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Area to cover</Label>
                <div className="flex flex-wrap gap-1">
                  {AREA_OPTIONS.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      disabled={submitting}
                      onClick={() => setArea(o.value)}
                      className={cn(
                        'rounded-md border px-2 py-1 text-xs transition-colors',
                        area === o.value
                          ? 'border-primary bg-accent font-medium'
                          : 'text-muted-foreground',
                      )}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                checked={autoBuild}
                disabled={submitting}
                onChange={(e) => setAutoBuild(e.target.checked)}
              />
              <span>
                <span className="block text-sm font-medium">
                  Add place names, walking paths and QR codes automatically
                </span>
                <span className="block text-xs text-muted-foreground">
                  Every named building, temple, ground, gate and parking becomes a place with a
                  tidied name and its own QR code, connected by the real roads and footpaths. Only
                  on a floor that has no places yet.
                </span>
              </span>
            </label>
            {fromLink.isPending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {mapStyle === 'drawn' || autoBuild
                  ? 'Reading the map data and drawing the map — this can take up to a minute…'
                  : 'Building the map image — this takes a few seconds…'}
              </p>
            )}
          </div>
        )}

        <div className={cn('mt-4', source !== 'file' && 'hidden')}>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) validateAndSet(f);
            }}
          />

          {file ? (
            <div className="overflow-hidden rounded-xl border bg-secondary">
              {file.type === 'application/pdf' ? (
                <div className="flex flex-col items-center justify-center gap-3 py-10">
                  <FileText className="h-12 w-12 text-primary/60" />
                  <p className="text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    PDF · page 1 will be used as the floor plan background
                  </p>
                </div>
              ) : (
                previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Floor plan preview"
                    className="max-h-[320px] w-full object-contain"
                  />
                )
              )}
              <div className="flex items-center justify-between border-t bg-card px-4 py-2 text-xs">
                <span className="truncate font-medium">{file.name}</span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setFile(null)}
                  disabled={submitting}
                >
                  Replace
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop}
              onClick={() => inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
              }}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-secondary/40 px-6 py-10 text-center transition-colors',
                'hover:border-primary/40 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-background text-primary shadow-soft">
                <ImagePlus className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-medium">Click to choose a file</p>
                <p className="text-xs text-muted-foreground">or drag and drop here</p>
              </div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground/80">
                PNG · JPG · WebP · PDF · max 25MB
              </p>
            </div>
          )}

          {phase !== 'idle' && (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">
                  {phase === 'uploading' ? 'Uploading floor plan…' : 'Saving to your account…'}
                </span>
                <span className="text-muted-foreground">
                  {phase === 'uploading' ? `${progress}%` : 'finalising…'}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full gradient-teal transition-all"
                  style={{ width: phase === 'uploading' ? `${progress}%` : '100%' }}
                />
              </div>
            </div>
          )}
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
          {source === 'link' ? (
            <Button
              type="button"
              onClick={() => void handleFromLink()}
              disabled={!link.trim() || submitting}
              className="gradient-teal text-primary-foreground"
            >
              {fromLink.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <MapIcon className="h-4 w-4" />
              )}
              {fromLink.isPending ? 'Building map…' : 'Use this map'}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={handleUpload}
              disabled={!file || submitting}
              className="gradient-teal text-primary-foreground"
            >
              <UploadCloud className="h-4 w-4" />
              {phase === 'uploading'
                ? 'Uploading…'
                : phase === 'registering'
                  ? 'Registering…'
                  : 'Upload & analyse'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
