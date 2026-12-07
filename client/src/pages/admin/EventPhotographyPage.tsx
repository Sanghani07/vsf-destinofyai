import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import axios from 'axios';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Copy, Download, ExternalLink, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/admin/PageHeader';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { useAuthStore } from '@/stores/authStore';
import { extractApiError } from '@/lib/api';
import { eventPhotosApi, type AdminEventPhoto } from '@/lib/api/eventPhotos';
import { detectFaces, loadFaceEngine, prepareImage } from '@/lib/faceEngine';
import { publicAppOrigin, publicOriginIsLanOnly, publicOriginIsLocalOnly } from '@/lib/publicUrl';

const PHOTOS_KEY = ['event-photos'] as const;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Progress {
  done: number;
  total: number;
  failed: number;
}

export function EventPhotographyPage() {
  const tenant = useAuthStore((s) => s.tenant);
  const qc = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [toDelete, setToDelete] = useState<AdminEventPhoto | null>(null);

  const { data: photos, isLoading } = useQuery({ queryKey: PHOTOS_KEY, queryFn: eventPhotosApi.list });

  const remove = useMutation({
    mutationFn: (id: string) => eventPhotosApi.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: PHOTOS_KEY }),
  });

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith('image/'));
    if (fileInput.current) fileInput.current.value = '';
    if (files.length === 0) return;

    setProgress({ done: 0, total: files.length, failed: 0 });
    try {
      await loadFaceEngine();
    } catch {
      setProgress(null);
      toast.error('Could not load the face recognition files. Check your connection and try again.');
      return;
    }

    let failed = 0;
    let lastError = '';
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i]!;
      try {
        const image = await prepareImage(file);
        const [faces, thumb] = await Promise.all([detectFaces(image.canvas), image.makeThumb()]);
        const payload = { file, thumb, width: image.width, height: image.height, faces };
        try {
          await eventPhotosApi.upload(payload);
        } catch (err) {
          // The API allows a fixed number of requests per minute; on a big
          // batch, pause and retry once instead of failing the photo.
          if (axios.isAxiosError(err) && err.response?.status === 429) {
            await wait(20_000);
            await eventPhotosApi.upload(payload);
          } else {
            throw err;
          }
        }
      } catch (err) {
        failed += 1;
        lastError = axios.isAxiosError(err) ? extractApiError(err).message : 'This file could not be read as a photo';
      }
      setProgress({ done: i + 1, total: files.length, failed });
      if ((i + 1) % 5 === 0) void qc.invalidateQueries({ queryKey: PHOTOS_KEY });
    }

    await qc.invalidateQueries({ queryKey: PHOTOS_KEY });
    setProgress(null);
    const ok = files.length - failed;
    if (ok > 0) toast.success(`${ok} photo${ok === 1 ? '' : 's'} added`);
    if (failed > 0) toast.error(`${failed} photo${failed === 1 ? '' : 's'} could not be added — ${lastError}`);
  };

  const busy = progress !== null;
  const withFaces = (photos ?? []).filter((p) => p.faceCount > 0).length;

  return (
    <>
      <PageHeader
        eyebrow="Event"
        title="Event photography"
        description="Upload the festival photos here. Visitors take a selfie on their phone and get every photo they appear in."
        actions={
          <>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => void onFiles(e.target.files)}
            />
            <Button
              className="gradient-teal text-primary-foreground"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
            >
              {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-1 h-4 w-4" />}
              {busy ? `Adding ${progress.done} of ${progress.total}…` : 'Upload photos'}
            </Button>
          </>
        }
      />

      {tenant && <ShareCard slug={tenant.slug} />}

      {busy && (
        <div className="mb-6">
          <div className="h-2 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full gradient-teal transition-all"
              style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Finding the faces in each photo — keep this page open until it finishes.
          </p>
        </div>
      )}

      {!isLoading && photos && photos.length > 0 && (
        <p className="mb-3 text-sm text-muted-foreground">
          {photos.length} photo{photos.length === 1 ? '' : 's'} · {withFaces} with at least one face
        </p>
      )}

      {isLoading && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-xl" />
          ))}
        </div>
      )}

      {!isLoading && (photos?.length ?? 0) === 0 && !busy && (
        <EmptyState
          icon={Camera}
          title="No event photos yet"
          description="Upload the photos taken at the festival. Faces are found automatically so visitors can search with a selfie."
          action={
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              Upload photos
            </Button>
          }
        />
      )}

      {!isLoading && photos && photos.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => (
            <div key={p.id} className="group relative overflow-hidden rounded-xl border bg-card">
              <a href={p.url} target="_blank" rel="noreferrer">
                <img
                  src={p.thumbUrl}
                  alt={p.originalName ?? 'Event photo'}
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
              </a>
              <Badge variant="outline" className="absolute left-2 top-2 bg-background/90">
                {p.faceCount === 0 ? 'No faces' : `${p.faceCount} face${p.faceCount === 1 ? '' : 's'}`}
              </Badge>
              <Button
                size="icon"
                variant="secondary"
                aria-label="Delete photo"
                className="absolute right-2 top-2 h-8 w-8 bg-background/90 text-destructive hover:bg-background"
                onClick={() => setToDelete(p)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Delete this photo?"
        description="The photo is removed for everyone and will no longer appear in selfie searches."
        confirmLabel="Delete photo"
        isLoading={remove.isPending}
        onConfirm={async () => {
          if (!toDelete) return;
          try {
            await remove.mutateAsync(toDelete.id);
            toast.success('Photo deleted');
          } catch (err) {
            toast.error(extractApiError(err).message);
          }
          setToDelete(null);
        }}
      />
    </>
  );
}

/** Link + QR code that visitors open to find their photos. */
function ShareCard({ slug }: { slug: string }) {
  const link = `${publicAppOrigin()}/e/${slug}/photos`;
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 480 })
      .then((url) => !cancelled && setQr(url))
      .catch(() => !cancelled && setQr(null));
    return () => {
      cancelled = true;
    };
  }, [link]);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy the link');
    }
  };

  const localOnly = publicOriginIsLocalOnly();
  const lanOnly = publicOriginIsLanOnly();

  return (
    <Card className="mb-6 border-border/70">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        {qr ? (
          <img src={qr} alt="QR code for the visitor photo page" className="h-28 w-28 shrink-0 rounded-lg border" />
        ) : (
          <Skeleton className="h-28 w-28 shrink-0 rounded-lg" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Visitor page: find my photos</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Scanning this QR code opens the front camera. The visitor takes a selfie and sees only the photos they are in. No login needed.
          </p>
          <p className="mt-2 truncate font-mono text-xs text-muted-foreground" title={link}>
            {link}
          </p>
          {localOnly && (
            <p className="mt-1 text-xs text-destructive">
              This link says “localhost”, so it only works on this computer, not on phones.
            </p>
          )}
          {lanOnly && (
            <p className="mt-1 text-xs text-muted-foreground">
              This is this computer’s network address: it works for phones on the same Wi-Fi or
              hotspot, and each phone shows a security warning once before the page opens.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void onCopy()}>
              <Copy className="mr-1 h-3.5 w-3.5" />
              Copy link
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={link} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-3.5 w-3.5" />
                Open page
              </a>
            </Button>
            {qr && (
              <Button size="sm" variant="outline" asChild>
                <a href={qr} download={`find-my-photos-qr-${slug}.png`}>
                  <Download className="mr-1 h-3.5 w-3.5" />
                  Download QR
                </a>
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
