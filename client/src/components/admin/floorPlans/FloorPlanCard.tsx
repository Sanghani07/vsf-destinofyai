import { useState } from 'react';
import { FileText, Globe2, RefreshCw, Ruler } from 'lucide-react';
import type { FloorPlan } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateFloorPlanMeta } from '@/hooks/useFloorPlans';
import { MapNorthSection } from './MapNorthSection';
import { PlaceOnMapDialog } from './PlaceOnMapDialog';
import { extractApiError } from '@/lib/api';
import { toast } from 'sonner';

function formatRelative(iso: string): string {
  const d = new Date(iso);
  const m = Math.round((Date.now() - d.getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return d.toLocaleDateString();
}

interface Props {
  plan: FloorPlan;
  onReplace: () => void;
}

function isPdf(plan: FloorPlan) {
  return plan.fileName?.toLowerCase().endsWith('.pdf') ||
         plan.fileUrl?.toLowerCase().includes('.pdf');
}

function pdfThumbUrl(url: string) {
  // Cloudinary: convert page 1 of PDF to a JPEG thumbnail on the fly.
  return url.replace('/upload/', '/upload/pg_1,w_400,f_jpg/');
}

export function FloorPlanCard({ plan, onReplace }: Props) {
  const [widthVal, setWidthVal]   = useState(plan.widthMeters?.toString() ?? '');
  const [heightVal, setHeightVal] = useState(plan.heightMeters?.toString() ?? '');
  const [thumbError, setThumbError] = useState(false);
  const [placing, setPlacing] = useState(false);
  // Pixel size of the plan image — lets the admin sanity-check metres per pixel.
  const [imgPx, setImgPx] = useState<{ w: number; h: number } | null>(null);
  const updateMeta = useUpdateFloorPlanMeta(plan.floorId);
  const metresPerPx =
    imgPx && widthVal && parseFloat(widthVal) > 0 ? parseFloat(widthVal) / imgPx.w : null;
  const suggestedHeight = metresPerPx && imgPx ? (metresPerPx * imgPx.h).toFixed(2) : null;

  const handleSaveScale = async () => {
    const w = widthVal  ? parseFloat(widthVal)  : undefined;
    const h = heightVal ? parseFloat(heightVal) : undefined;
    if ((w !== undefined && (isNaN(w) || w <= 0)) ||
        (h !== undefined && (isNaN(h) || h <= 0))) {
      toast.error('Width and height must be positive numbers.');
      return;
    }
    try {
      await updateMeta.mutateAsync({ id: plan.id, input: { widthMeters: w, heightMeters: h } });
      toast.success('Floor scale saved — new edges will use accurate distances.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const scaleSet = plan.widthMeters != null;

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-soft">
      <div className="grid gap-0 md:grid-cols-[200px_1fr]">
        <div className="aspect-[4/3] w-full bg-secondary md:aspect-auto md:h-full overflow-hidden">
          {!thumbError ? (
            <img
              src={isPdf(plan) ? pdfThumbUrl(plan.fileUrl) : plan.fileUrl}
              alt={plan.fileName}
              loading="lazy"
              onError={() => setThumbError(true)}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (!isPdf(plan) && img.naturalWidth > 0) setImgPx({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
              <FileText className="h-10 w-10 shrink-0" style={{ color: '#14b8a6' }} />
              <span className="text-xs font-medium text-muted-foreground line-clamp-2">
                {plan.fileName}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{plan.fileName}</p>
            <p className="text-xs text-muted-foreground">
              v{plan.version} · uploaded {formatRelative(plan.uploadedAt)}
            </p>
          </div>

          {/* Real-world scale — used by the graph editor for accurate edge distances */}
          <div className="rounded-lg border bg-secondary/40 p-3">
            <div className="mb-2 flex items-center gap-1.5">
              <Ruler className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="text-xs font-medium">Real-world scale</span>
              {scaleSet && (
                <span className="ml-auto text-[11px] text-success">
                  {plan.widthMeters}m × {plan.heightMeters ?? '?'}m
                </span>
              )}
            </div>
            <p className="mb-3 text-[11px] text-muted-foreground">
              Enter the real-world size of the <strong>whole image</strong> — including the white margin,
              border and title block — not just the building. Room positions and live tracking are
              measured as fractions of the whole image, so a building-only size puts patients in the
              wrong place.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px]">Width (m)</Label>
                <Input
                  type="number"
                  min="1"
                  step="0.1"
                  placeholder="e.g. 45"
                  value={widthVal}
                  onChange={(e) => setWidthVal(e.target.value)}
                  className="h-7 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px]">
                  Height (m) <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  type="number"
                  min="1"
                  step="0.1"
                  placeholder="auto from image"
                  value={heightVal}
                  onChange={(e) => setHeightVal(e.target.value)}
                  className="h-7 text-xs"
                />
              </div>
            </div>
            {imgPx && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Image: {imgPx.w} × {imgPx.h} px
                {metresPerPx && (
                  <>
                    {' '}· {metresPerPx.toFixed(4)} m per pixel
                    {!heightVal && suggestedHeight && <> · height from proportions ≈ {suggestedHeight} m</>}
                  </>
                )}
              </p>
            )}
            <Button
              size="sm"
              variant="outline"
              className="mt-2 h-7 text-xs"
              onClick={handleSaveScale}
              disabled={updateMeta.isPending || (!widthVal && !heightVal)}
            >
              {updateMeta.isPending ? 'Saving…' : 'Save scale'}
            </Button>
          </div>

          {!isPdf(plan) && <MapNorthSection plan={plan} />}

          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onReplace}>
              <RefreshCw className="h-3.5 w-3.5" />
              Replace
            </Button>
            {!isPdf(plan) && (
              <Button variant="outline" size="sm" onClick={() => setPlacing(true)}>
                <Globe2 className="h-3.5 w-3.5" />
                {plan.geoLat != null ? 'Adjust on map' : 'Place on map'}
              </Button>
            )}
          </div>
          {!isPdf(plan) && <PlaceOnMapDialog plan={plan} open={placing} onOpenChange={setPlacing} />}
        </div>
      </div>
    </div>
  );
}
