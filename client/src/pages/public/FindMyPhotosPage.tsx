import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Camera, ChevronLeft, ChevronRight, Download, ImageOff, Loader2, RefreshCw, X } from 'lucide-react';
import { extractApiError } from '@/lib/api';
import { eventPhotosApi, type EventPhoto } from '@/lib/api/eventPhotos';
import { detectFaces, loadFaceEngine, prepareImage } from '@/lib/faceEngine';

// ---- Selfie quality rules (see `search`) --------------------------------
const SELFIE_FRAMES = 5; // frames captured per selfie
const SELFIE_MIN_FRAMES = 3; // good frames needed to search at all
const SELFIE_MIN_FACE_PX = 110; // face width in the frame — closer = more reliable
const SELFIE_MIN_SCORE = 0.8; // detector confidence that it is a clear face
const SECOND_FACE_MAX = 0.5; // a second face this large (vs the main one) = not a selfie
const SELFIE_MAX_SPREAD = 0.4; // frames further apart than this disagree

function faceDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += (a[i]! - b[i]!) ** 2;
  return Math.sqrt(sum);
}

type Stage =
  | { name: 'start' }
  | { name: 'camera' }
  | { name: 'searching'; selfie: string }
  | { name: 'results'; selfie: string; photos: EventPhoto[] };

/**
 * Visitor page (no login): take a selfie → see every event photo you are in.
 * The selfie is analysed on the phone; only its face signature is sent.
 */
export function FindMyPhotosPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const { data: event, isLoading, isError } = useQuery({
    queryKey: ['public-event', slug],
    queryFn: () => eventPhotosApi.publicEvent(slug),
    retry: false,
  });

  const [stage, setStage] = useState<Stage>({ name: 'start' });
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const autoOpened = useRef(false);
  const mounted = useRef(true);
  const capturing = useRef(false);
  const navigate = useNavigate();
  const [viewing, setViewing] = useState<number | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  // Matched photos, fetched as files right away: saving then happens inside
  // the tap itself (phones only open the Save/Share sheet straight from a tap).
  const files = useRef(new Map<string, File>());

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopCamera();
    };
  }, [stopCamera]);

  // Start downloading the face files as soon as the page opens.
  useEffect(() => {
    void loadFaceEngine().catch(() => undefined);
  }, []);

  // Attach the stream once the <video> for the camera stage is mounted.
  useEffect(() => {
    if (stage.name === 'camera' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => undefined);
    }
  }, [stage.name]);

  // `auto` = opened by the page itself (QR scan / "try again"), not by a tap.
  const openCamera = useCallback(async (auto = false) => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      // Camera API unavailable (old browser, or the page is not on https).
      // There is deliberately no "pick a photo" fallback: only a live selfie
      // is accepted, so a picture of someone else can't be used to search.
      setStage({ name: 'start' });
      if (!auto) setError('This browser cannot open the camera here. Open the link in Safari or Chrome.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      setStage({ name: 'camera' });
    } catch {
      setError('Camera access was blocked. Allow the camera for this page, then tap “Take a selfie”.');
      setStage({ name: 'start' });
    }
  }, []);

  // Scanning the QR lands straight in selfie mode: front camera on, no taps.
  const hasPhotos = (event?.photoCount ?? 0) > 0;
  useEffect(() => {
    if (hasPhotos && !autoOpened.current) {
      autoOpened.current = true;
      void openCamera(true);
    }
  }, [hasPhotos, openCamera]);

  // `shots` are frames of the same selfie taken moments apart. A selfie is
  // only searched when it is good enough to identify one person reliably;
  // otherwise the visitor is asked to retake it. A poor selfie is what makes
  // face matching show the wrong person, so it is refused, not guessed at.
  const search = async (shots: Blob[]) => {
    const selfie = URL.createObjectURL(shots[0]!);
    setError(null);
    setStage({ name: 'searching', selfie });
    const retakeWith = async (message: string) => {
      await openCamera(true);
      setError(message);
    };
    try {
      const descriptors: number[][] = [];
      let sawFace = false;
      let tooFar = false;
      let crowded = false;
      for (const shot of shots) {
        const prepared = await prepareImage(shot);
        const faces = await detectFaces(prepared.canvas);
        const face = faces[0]; // largest face in the frame
        if (!face) continue;
        sawFace = true;
        const area = (f: typeof face) => f.box.width * f.box.height;
        if (faces[1] && area(faces[1]) > SECOND_FACE_MAX * area(face)) {
          crowded = true;
          continue;
        }
        if (face.box.width * prepared.canvas.width < SELFIE_MIN_FACE_PX || face.score < SELFIE_MIN_SCORE) {
          tooFar = true;
          continue;
        }
        descriptors.push(face.descriptor);
      }

      if (descriptors.length < SELFIE_MIN_FRAMES) {
        await retakeWith(
          !sawFace
            ? 'No face found. Face the camera in good light and try again.'
            : crowded
              ? 'More than one face is in the picture. Take the selfie with only you in it.'
              : tooFar
                ? 'Your face is too small or unclear. Hold the phone closer, in good light, and try again.'
                : 'The selfie was not clear enough. Hold still and try again.',
        );
        return;
      }
      // The frames must agree with each other; if they don't, the phone or
      // the face moved and none of them can be trusted.
      let spread = 0;
      for (let a = 0; a < descriptors.length; a += 1) {
        for (let b = a + 1; b < descriptors.length; b += 1) {
          spread = Math.max(spread, faceDistance(descriptors[a]!, descriptors[b]!));
        }
      }
      if (spread > SELFIE_MAX_SPREAD) {
        await retakeWith('The selfie was blurred. Hold the phone still and try again.');
        return;
      }

      const photos = await eventPhotosApi.match(slug, descriptors);
      setStage({ name: 'results', selfie, photos });
    } catch (err) {
      const api = extractApiError(err);
      setError(api.code === 'UNKNOWN' ? 'Something went wrong while searching. Please try again.' : api.message);
      setStage({ name: 'start' });
    }
  };

  const grabFrame = (video: HTMLVideoElement) =>
    new Promise<Blob | null>((resolve) => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext('2d')?.drawImage(video, 0, 0);
      canvas.toBlob(resolve, 'image/jpeg', 0.92);
    });

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || capturing.current) return;
    capturing.current = true;
    try {
      const shots: Blob[] = [];
      for (let i = 0; i < SELFIE_FRAMES; i += 1) {
        if (i > 0) await new Promise((r) => setTimeout(r, 150));
        const shot = await grabFrame(video);
        if (shot) shots.push(shot);
      }
      stopCamera();
      if (shots.length > 0) await search(shots);
    } finally {
      capturing.current = false;
    }
  };

  const cancelCamera = () => {
    stopCamera();
    setError(null);
    setStage({ name: 'start' });
  };

  const retake = () => {
    setViewing(null);
    stopCamera();
    void openCamera(true);
  };


  // Fetch the full photos as soon as they are matched.
  const resultIds = stage.name === 'results' ? stage.photos.map((p) => p.id).join(',') : '';
  useEffect(() => {
    if (stage.name !== 'results') return;
    for (const [i, p] of stage.photos.entries()) {
      if (files.current.has(p.id)) continue;
      void fetch(p.url)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then((b) => {
          const ext = b.type.includes('png') ? 'png' : 'jpg';
          files.current.set(p.id, new File([b], `${slug}-photo-${i + 1}.${ext}`, { type: b.type || 'image/jpeg' }));
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultIds]);

  /** Save photos: the phone's Save/Share sheet (→ gallery) when it has one, else a normal download. */
  const save = async (photos: EventPhoto[]) => {
    const ready = photos.map((p) => files.current.get(p.id)).filter((f): f is File => Boolean(f));
    const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isPhone && ready.length === photos.length && nav.canShare?.({ files: ready })) {
      try {
        await navigator.share({ files: ready });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === 'AbortError') return; // closed the sheet
      }
    }
    // Plain downloads, one after another.
    setSaving(photos.length > 1 ? 'all' : photos[0]!.id);
    try {
      for (const [i, p] of photos.entries()) {
        let file = files.current.get(p.id);
        if (!file) {
          const b = await (await fetch(p.url)).blob();
          file = new File([b], `${slug}-photo-${i + 1}.jpg`, { type: b.type || 'image/jpeg' });
        }
        const href = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = href;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 4000);
        if (i < photos.length - 1) await new Promise((r) => setTimeout(r, 450));
      }
    } catch {
      setError("Couldn't download the photo. Please try again.");
    } finally {
      setSaving(null);
    }
  };

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/'));
  const photos = stage.name === 'results' ? stage.photos : [];
  const shown = viewing != null ? photos[viewing] : undefined;

  return (
    <div className="relative min-h-[100dvh] overflow-x-hidden" style={{ background: '#04101f', color: '#f1f5f9' }}>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <span className="absolute -left-24 -top-24 h-80 w-80 rounded-full blur-3xl" style={{ background: 'rgba(168,85,247,0.28)' }} />
        <span className="absolute -right-28 top-1/3 h-96 w-96 rounded-full blur-3xl" style={{ background: 'rgba(236,72,153,0.18)' }} />
        <span className="absolute -bottom-32 left-1/4 h-80 w-80 rounded-full blur-3xl" style={{ background: 'rgba(20,184,166,0.2)' }} />
      </div>

      <div className="relative mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 pb-8">
        <header className="flex items-center gap-3 py-4">
          <button type="button" onClick={goBack} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full" style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(148,163,184,0.25)' }}>
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: '#e879f9' }}>Event photos</p>
            <p className="truncate text-sm font-extrabold">{event?.name ?? 'DestinofyAI'}</p>
          </div>
          <img src="/logo-sm.png" alt="DestinofyAI" className="h-8 w-8 rounded-lg object-contain" />
        </header>

        {isLoading && (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin" style={{ color: '#e879f9' }} />
          </div>
        )}

        {isError && (
          <Panel>
            <p className="text-base font-bold">Event not found</p>
            <p className="mt-1 text-sm" style={{ color: '#94a3b8' }}>This link is not valid. Scan the QR code at the event again.</p>
          </Panel>
        )}

        {event && stage.name === 'start' && (
          <Panel>
            <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl" style={{ background: 'linear-gradient(135deg, #a855f7, #ec4899)' }}>
              <Camera className="h-7 w-7 text-white" />
            </span>
            <h1 className="mt-4 text-2xl font-black">Find my photos</h1>
            <p className="mt-1 text-sm" style={{ color: '#94a3b8' }}>Take a selfie — we show every photo of you from {event.name}, ready to download.</p>
            {error && <p className="mt-3 rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
            {event.photoCount === 0 ? (
              <p className="mt-4 text-sm" style={{ color: '#94a3b8' }}>No photos have been uploaded yet. Please check back later.</p>
            ) : (
              <button type="button" onClick={() => void openCamera()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-extrabold text-white" style={{ background: 'linear-gradient(90deg, #a855f7, #ec4899)' }}>
                <Camera className="h-4 w-4" /> Open selfie camera
              </button>
            )}
            <p className="mt-4 text-[11px]" style={{ color: '#64748b' }}>Your selfie stays on your phone. It is only used to find your photos and is not saved.</p>
          </Panel>
        )}

        {event && stage.name === 'camera' && (
          <div className="flex flex-1 flex-col items-center gap-4">
            <p className="text-center text-sm font-medium" style={{ color: '#cbd5e1' }}>Fit your face in the oval, in good light — only you in the picture.</p>
            {error && <p className="w-full rounded-xl px-3 py-2 text-center text-sm font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
            <div className="relative w-full overflow-hidden rounded-[28px]" style={{ border: '2px solid rgba(232,121,249,0.5)' }}>
              <video ref={videoRef} autoPlay playsInline muted className="aspect-[3/4] w-full -scale-x-100 bg-black object-cover" />
              {/* Oval face guide */}
              <div className="pointer-events-none absolute left-1/2 top-[46%] h-[62%] w-[66%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
                style={{ border: '3px dashed rgba(255,255,255,0.85)', boxShadow: '0 0 0 2000px rgba(4,16,31,0.35)' }} />
            </div>
            <div className="flex w-full items-center justify-between px-6">
              <button type="button" onClick={cancelCamera} className="w-20 text-sm font-semibold" style={{ color: '#cbd5e1' }}>Cancel</button>
              <button type="button" onClick={() => void capture()} aria-label="Take photo"
                className="flex h-20 w-20 items-center justify-center rounded-full transition-transform active:scale-90"
                style={{ background: 'linear-gradient(135deg, #a855f7, #ec4899)', boxShadow: '0 0 0 5px rgba(255,255,255,0.9), 0 10px 30px rgba(236,72,153,0.5)' }}>
                <Camera className="h-8 w-8 text-white" />
              </button>
              <span className="w-20" />
            </div>
          </div>
        )}

        {event && stage.name === 'searching' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
            <div className="relative h-36 w-36">
              <span className="absolute inset-0 animate-ping rounded-full" style={{ background: 'rgba(236,72,153,0.25)' }} />
              <img src={stage.selfie} alt="Your selfie" className="relative h-36 w-36 -scale-x-100 rounded-full object-cover" style={{ border: '3px solid #e879f9' }} />
            </div>
            <p className="text-base font-bold">Finding your photos…</p>
            <p className="text-sm" style={{ color: '#94a3b8' }}>Matching your face with every event photo</p>
          </div>
        )}

        {event && stage.name === 'results' && (
          <>
            <div className="mb-4 flex items-center gap-3">
              <img src={stage.selfie} alt="Your selfie" className="h-12 w-12 -scale-x-100 rounded-full object-cover" style={{ border: '2px solid #e879f9' }} />
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-black">
                  {photos.length === 0 ? 'No photos found' : `${photos.length} photo${photos.length === 1 ? '' : 's'} of you`}
                </h1>
                <p className="text-xs" style={{ color: '#94a3b8' }}>Tap a photo to view and download</p>
              </div>
              <button type="button" onClick={retake} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold" style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(148,163,184,0.3)' }}>
                <RefreshCw className="h-3.5 w-3.5" /> Retake
              </button>
            </div>
            {error && <p className="mb-3 rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}

            {photos.length === 0 ? (
              <Panel>
                <ImageOff className="mx-auto h-9 w-9" style={{ color: '#94a3b8' }} />
                <p className="mt-3 text-sm" style={{ color: '#cbd5e1' }}>
                  We could not match your face with confidence, so no photos are shown. Retake the selfie facing the camera in good light, or check back after more photos are added.
                </p>
              </Panel>
            ) : (
              <>
                <button type="button" onClick={() => void save(photos)} disabled={saving === 'all'}
                  className="mb-3 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold text-white disabled:opacity-60"
                  style={{ background: 'linear-gradient(90deg, #a855f7, #ec4899)' }}>
                  {saving === 'all' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {photos.length === 1 ? 'Download photo' : `Download all ${photos.length} photos`}
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  {photos.map((p, i) => (
                    <div key={p.id} className="relative overflow-hidden rounded-2xl" style={{ border: '1px solid rgba(148,163,184,0.2)' }}>
                      <button type="button" onClick={() => setViewing(i)} className="block w-full" aria-label={`View photo ${i + 1}`}>
                        <img src={p.thumbUrl} alt={`Photo ${i + 1}`} loading="lazy" className="aspect-square w-full object-cover" />
                      </button>
                      <button type="button" onClick={() => void save([p])} aria-label="Download photo"
                        className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full shadow-lg"
                        style={{ background: 'rgba(4,16,31,0.85)', border: '1px solid rgba(255,255,255,0.25)' }}>
                        {saving === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* Full-screen viewer */}
      {shown && viewing != null && (
        <div className="fixed inset-0 z-50 flex flex-col" style={{ background: 'rgba(2,6,14,0.97)' }}>
          <div className="flex items-center justify-between p-4">
            <p className="text-sm font-bold">{viewing + 1} / {photos.length}</p>
            <button type="button" onClick={() => setViewing(null)} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: 'rgba(255,255,255,0.1)' }}>
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
            <img src={shown.url} alt={`Photo ${viewing + 1}`} className="max-h-full max-w-full rounded-xl object-contain" />
            {viewing > 0 && (
              <button type="button" onClick={() => setViewing(viewing - 1)} aria-label="Previous" className="absolute left-2 flex h-11 w-11 items-center justify-center rounded-full" style={{ background: 'rgba(4,16,31,0.7)' }}>
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}
            {viewing < photos.length - 1 && (
              <button type="button" onClick={() => setViewing(viewing + 1)} aria-label="Next" className="absolute right-2 flex h-11 w-11 items-center justify-center rounded-full" style={{ background: 'rgba(4,16,31,0.7)' }}>
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>
          <div className="p-4 pb-8">
            <button type="button" onClick={() => void save([shown])} disabled={saving === shown.id}
              className="flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-extrabold text-white disabled:opacity-60"
              style={{ background: 'linear-gradient(90deg, #a855f7, #ec4899)' }}>
              {saving === shown.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              Download this photo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-3xl p-[1.5px]" style={{ background: 'linear-gradient(135deg, #a855f7, rgba(255,255,255,0.08) 50%, #ec4899)' }}>
      <div className="rounded-[22px] p-6 text-center" style={{ background: 'rgba(6,18,36,0.85)', backdropFilter: 'blur(14px)' }}>{children}</div>
    </div>
  );
}
