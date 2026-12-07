import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Camera, ChevronLeft, ChevronRight, Compass, Loader2, Maximize2, Navigation, RotateCcw, ScanSearch, X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { NavigateResponse, RouteFloor, RouteWaypoint } from '@destinofy/shared';
import { Skeleton } from '@/components/ui/skeleton';
import { PatientHeader } from '@/components/patient/PatientHeader';
import { SearchBar } from '@/components/patient/SearchBar';
import { SchematicMap } from '@/components/patient/SchematicMap';
import { VenueMapViews } from '@/components/patient/VenueMapViews';
import { TurnByTurnPanel } from '@/components/patient/TurnByTurnPanel';
import { FloorSwitcher } from '@/components/patient/FloorSwitcher';
import { useDestinations, useFloorGraph, useNavigateMutation, usePublicVenue, useResolveQr, useVectorMap } from '@/hooks/usePublicNav';
import { extractApiError } from '@/lib/api';
import { latLngToPlan, type PlanGeo } from '@/lib/geo';

import {
  STRIDE_M,
  useIndoorPositioning,
  type LivePosition,
  type RouteProgress,
} from '@/hooks/useIndoorPositioning';
import { angleDiff, resolveScale, toMetres, type FloorScale } from '@/lib/tracking/geometry';
import type { LiveMarker } from '@/components/patient/SchematicMap';

/** Live marker before the view assigns the floor order (it filters by floorId). */
type LiveMarkerInput = LivePosition & Omit<LiveMarker, 'x' | 'y' | 'floor'>;
import { ManualLocationModal } from '@/components/patient/ManualLocationModal';

const D = {
  bg:       '#0b1221',
  surface:  '#0f1a2e',
  border:   '#1e2d42',
  text:     '#e2e8f0',
  muted:    '#64748b',
  subtle:   '#1e2d42',
} as const;

const LANGUAGES = [
  { code: 'en' as const, label: 'English',    bcp47: 'en-US' },
  { code: 'hi' as const, label: 'हिंदी',      bcp47: 'hi-IN' },
  { code: 'gu' as const, label: 'ગુજરાતી',   bcp47: 'gu-IN' },
  { code: 'mr' as const, label: 'मराठी',      bcp47: 'mr-IN' },
  { code: 'ta' as const, label: 'தமிழ்',      bcp47: 'ta-IN' },
];
type LangCode = 'en' | 'hi' | 'gu' | 'mr' | 'ta';

function detectLang(): LangCode {
  const nav = (navigator.language ?? '').toLowerCase();
  if (nav.startsWith('hi')) return 'hi';
  if (nav.startsWith('gu')) return 'gu';
  if (nav.startsWith('mr')) return 'mr';
  if (nav.startsWith('ta')) return 'ta';
  return 'en';
}

const PLACEHOLDERS: Record<LangCode, string> = {
  en: 'Where to? Try cardiology, x-ray, Dr. Mehta…',
  hi: 'कहाँ जाना है? जैसे - हृदय रोग, X-Ray, डॉ. मेहता…',
  gu: 'ક્યાં જવું છે? જેમ કે - હૃદય, X-Ray, ડૉ. મહેતા…',
  mr: 'कुठे जायचे आहे? जसे - हृदयरोग, X-Ray, डॉ. मेहता…',
  ta: 'எங்கே செல்ல வேண்டும்? எ.கா - இதயவியல், X-Ray…',
};

export function NavigatePage() {
  const { venueId } = useParams<{ venueId: string }>();
  const [params, setParams] = useSearchParams();
  const fromLocationId = params.get('from') ?? undefined;
  const qrCode = params.get('qr') ?? undefined;
  // Debug tools (simulate steps, engine readout) only with ?debug=1 — never shown to patients.
  const debugMode = params.get('debug') === '1';

  const qr = useResolveQr(qrCode);
  const destinations = useDestinations(venueId);
  const navigateMutation = useNavigateMutation();

  const [route, setRoute] = useState<NavigateResponse | null>(null);
  const [currentFloorId, setCurrentFloorId] = useState<string | null>(null);
  const [language, setLanguage] = useState<LangCode>(detectLang);
  const [lastQuery, setLastQuery] = useState<string>('');
  const [showManualModal, setShowManualModal] = useState(false);
  const bcp47 = LANGUAGES.find((l) => l.code === language)!.bcp47;

  // ── Real-world scale of each floor plan ────────────────────────────────
  // Positions are fractions of the plan image; metres only matter for step
  // length. Use the admin-set size; else a 50 m-wide guess that keeps the
  // image's own aspect ratio (never a square).
  const floorMeta = useMemo(() => {
    const m: Record<string, {
      widthMeters?: number; heightMeters?: number; planUrl?: string;
      planUpHeadingDeg?: number; name: string; order: number;
      geoLat?: number | null; geoLng?: number | null;
    }> = {};
    if (qr.data) {
      m[qr.data.floorId] = {
        widthMeters: qr.data.floorWidthMeters,
        heightMeters: qr.data.floorHeightMeters,
        planUrl: qr.data.floorPlanUrl,
        planUpHeadingDeg: qr.data.floorPlanUpHeadingDeg,
        name: qr.data.floorName,
        order: qr.data.floorOrder,
        geoLat: qr.data.floorGeoLat,
        geoLng: qr.data.floorGeoLng,
      };
    }
    for (const f of route?.route.floors ?? []) {
      m[f.id] = {
        widthMeters: f.widthMeters, heightMeters: f.heightMeters, planUrl: f.planUrl,
        planUpHeadingDeg: f.planUpHeadingDeg, name: f.name, order: f.order,
        geoLat: f.geoLat ?? m[f.id]?.geoLat, geoLng: f.geoLng ?? m[f.id]?.geoLng,
      };
    }
    return m;
  }, [qr.data, route]);
  const planAspects = usePlanAspects(Object.values(floorMeta).map((f) => f.planUrl));
  const scaleFor = useCallback(
    (floorId: string) => {
      const f = floorMeta[floorId];
      return resolveScale(f?.widthMeters, f?.heightMeters, f?.planUrl ? planAspects[f.planUrl] ?? null : null);
    },
    [floorMeta, planAspects],
  );

  // "Map north" set by the admin: which compass heading is "up" on each plan.
  const planUpFor = useCallback(
    (floorId: string) => floorMeta[floorId]?.planUpHeadingDeg ?? null,
    [floorMeta],
  );

  const tracking = useIndoorPositioning(scaleFor, planUpFor);

  // ── GPS + PDR fusion (outdoors) ─────────────────────────────────────────
  // When the floor the visitor is on is placed on the map (an open-air
  // campus), every GPS fix is fused into the step tracking.
  const trackFloorId = tracking.position?.floorId;
  const gpsPlan = useMemo((): PlanGeo | null => {
    const f = trackFloorId ? floorMeta[trackFloorId] : undefined;
    if (!f || f.geoLat == null || f.geoLng == null || !f.widthMeters || !f.heightMeters) return null;
    return { lat: f.geoLat, lng: f.geoLng, widthM: f.widthMeters, heightM: f.heightMeters, headingDeg: f.planUpHeadingDeg ?? 0 };
  }, [trackFloorId, floorMeta]);
  const gpsFixRef = useRef(tracking.gpsFix);
  gpsFixRef.current = tracking.gpsFix;
  useEffect(() => {
    if (!gpsPlan || !trackFloorId || typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    let id: number | null = null;
    try {
      id = navigator.geolocation.watchPosition(
        (pos) => {
          const p = latLngToPlan(gpsPlan, pos.coords.latitude, pos.coords.longitude);
          // Only fixes on the campus plan count.
          if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
          gpsFixRef.current({ x: p.x, y: p.y, floorId: trackFloorId }, pos.coords.accuracy);
        },
        () => { /* no GPS (denied / indoors): steps alone keep tracking */ },
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
      );
    } catch {
      /* geolocation needs https — steps alone keep tracking */
    }
    return () => {
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, [gpsPlan, trackFloorId]);

  // Everything the map needs to draw the walking figure (floor filtering happens in the views).
  const liveMarker = useMemo((): LiveMarkerInput | null => {
    const p = tracking.position;
    if (!p) return null;
    const sc = scaleFor(p.floorId);
    // Face where the phone really points (compass + gyro), else the last steps.
    // Never the route's direction: that drew "straight ahead" while the
    // patient had actually turned.
    const bearing =
      (tracking.compassReliable ? tracking.phoneBearing : null) ??
      tracking.lastStepBearing;
    const facing = bearing != null
      ? {
          dx: Math.sin((bearing * Math.PI) / 180) / sc.widthM,
          dy: -Math.cos((bearing * Math.PI) / 180) / sc.heightM,
        }
      : null;
    const stopped = tracking.status !== 'TRACKING' && !tracking.gpsLive && tracking.metresSinceAnchor > 0;
    return {
      ...p,
      walking: tracking.isWalking,
      facing,
      tone: stopped ? 'idle' : tracking.followingRoute ? 'on' : 'off',
      accuracyFrac: tracking.status === 'TRACKING' || tracking.gpsLive || tracking.metresSinceAnchor > 0
        ? tracking.accuracyM / sc.widthM
        : null,
    };
  }, [
    tracking.position, tracking.compassReliable, tracking.phoneBearing, tracking.followingRoute,
    tracking.routeBearing, tracking.lastStepBearing, tracking.status, tracking.metresSinceAnchor,
    tracking.isWalking, tracking.accuracyM, tracking.gpsLive, scaleFor,
  ]);

  // Anchor at the scanned QR's exact location (fractions of the plan image).
  useEffect(() => {
    if (!qr.data) return;
    tracking.anchor(
      { x: qr.data.locationX, y: qr.data.locationY, floorId: qr.data.floorId },
      qr.data.locationName,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qr.data?.locationId]);

  // No QR — the visitor picked where they are: anchor at the route's start
  // (that place), so "You are here" and live tracking start from it.
  const pickedStart = !qrCode ? route?.route.waypoints[0] : undefined;
  useEffect(() => {
    if (!pickedStart) return;
    tracking.anchor({ x: pickedStart.x, y: pickedStart.y, floorId: pickedStart.floorId }, pickedStart.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedStart?.locationId]);

  // Follow a route: the dot is snapped to it. Re-feeding the same route (a
  // language switch, a scale that finished loading) resumes, not restarts.
  const routeKey = route
    ? `${route.route.fromLocationId}>${route.route.toLocationId}>${route.route.waypoints.length}`
    : null;
  const lastRouteKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!route) {
      lastRouteKeyRef.current = null;
      tracking.setRoute(null);
      return;
    }
    const resume = lastRouteKeyRef.current === routeKey;
    lastRouteKeyRef.current = routeKey;
    tracking.setRoute(
      route.route.waypoints.map((w) => ({ x: w.x, y: w.y, floorId: w.floorId, locationId: w.locationId })),
      { resume },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, routeKey, scaleFor]);

  // Show the floor the patient is actually on as they move between floors.
  useEffect(() => {
    if (route && tracking.position?.floorId) setCurrentFloorId(tracking.position.floorId);
  }, [route, tracking.position?.floorId]);

  // Debug keyboard: W = one step along the route; arrow keys = one step
  // towards up/right/down/left on the plan (to test wrong-way / sideways).
  const routeBearingRef = useRef<number | null>(null);
  routeBearingRef.current = tracking.routeBearing ?? tracking.lastStepBearing;
  useEffect(() => {
    if (!debugMode) return;
    const arrows: Record<string, number> = { ArrowUp: 0, ArrowRight: 90, ArrowDown: 180, ArrowLeft: 270 };
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.key in arrows) {
        e.preventDefault();
        tracking.simulateStep(STRIDE_M, arrows[e.key]);
      } else if (e.key === 'w' || e.key === 'W') {
        tracking.simulateStep(STRIDE_M, routeBearingRef.current ?? undefined);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [debugMode, tracking.simulateStep]);

  // Without a QR (the visitor picked their position), names come from the
  // venue and from the route's first point.
  const publicVenue = usePublicVenue(qr.data ? undefined : venueId);
  const venueName = qr.data?.venueName ?? publicVenue.data?.name;
  const currentLocationName = qr.data?.locationName ?? route?.route.waypoints[0]?.name;

  useEffect(() => {
    if (!route && qr.data?.floorId) setCurrentFloorId(qr.data.floorId);
  }, [route, qr.data?.floorId]);

  useEffect(() => {
    if (route?.route.floors[0]?.id) setCurrentFloorId(route.route.floors[0].id);
  }, [route]);

  const runNavigate = async (from: string, query: string, lang: LangCode) => {
    try {
      const result = await navigateMutation.mutateAsync({
        fromLocationId: from, query, language: lang, accessible: false,
      });
      setRoute(result);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const handleSetLanguage = async (l: LangCode) => {
    setLanguage(l);
    if (lastQuery && fromLocationId) {
      await runNavigate(fromLocationId, lastQuery, l);
    } else {
      setRoute(null);
      if (qr.data?.floorId) setCurrentFloorId(qr.data.floorId);
    }
  };

  const handleSubmit = async (query: string) => {
    if (!fromLocationId) {
      toast.error('Scan a QR at the entrance first to set your location.');
      return;
    }
    setLastQuery(query);
    await runNavigate(fromLocationId, query, language);
  };

  // ?to=<place> (e.g. the event home's "Take me to the stalls"): find that
  // route straight away, once.
  const autoTo = params.get('to');
  const autoRan = useRef(false);
  useEffect(() => {
    if (!autoTo || !fromLocationId || autoRan.current) return;
    // Started after mount settles (not inside a throw-away first mount), so
    // the request's "finding your route" state always clears.
    const t = setTimeout(() => {
      autoRan.current = true;
      void handleSubmit(autoTo);
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTo, fromLocationId]);

  // Off-route: recompute from the last route point the patient reached.
  const reroute = async () => {
    const passed = tracking.routeProgress?.passedIndex ?? 0;
    const fromWp = route?.route.waypoints[passed];
    if (!fromWp || !lastQuery) return;
    setParams((p) => {
      p.set('from', fromWp.locationId);
      return p;
    });
    await runNavigate(fromWp.locationId, lastQuery, language);
  };

  const reset = () => {
    setRoute(null);
    if (qr.data?.floorId) setCurrentFloorId(qr.data.floorId);
  };

  const awaitingFloor = tracking.routeProgress?.awaitingFloorId
    ? floorMeta[tracking.routeProgress.awaitingFloorId]
    : undefined;

  return (
    <div className="flex min-h-screen flex-col" style={{ background: D.bg }}>
      <PatientHeader venueName={venueName} currentLocationName={currentLocationName} dark />

      <main className="container flex-1 py-4 space-y-4">
        <TrackingBanner
          tracking={tracking}
          hasRoute={!!route}
          awaitingFloorName={awaitingFloor?.name}
          debugMode={debugMode}
          scaleIsReal={tracking.position ? scaleFor(tracking.position.floorId).isReal : true}
          scaleFor={scaleFor}
          onPickRoom={() => setShowManualModal(true)}
          onReroute={reroute}
          eventMode={Boolean(qr.data?.eventSlug) || params.get('event') === '1'}
        />

        {/* Status messages */}
        {!qrCode && !fromLocationId && <ScanRequiredCard />}

        {qr.isLoading && (
          <div className="flex items-center gap-2 text-sm" style={{ color: D.muted }}>
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: '#14b8a6' }} />
            Loading your starting point…
          </div>
        )}

        {qr.isError && (
          <div className="rounded-xl border px-4 py-3 text-sm"
            style={{ background: 'rgba(239,68,68,0.08)', borderColor: 'rgba(239,68,68,0.3)', color: '#fca5a5' }}>
            {extractApiError(qr.error).message}
          </div>
        )}

        {fromLocationId && (
          <div className="space-y-2">
            <LanguagePicker language={language} onChange={handleSetLanguage} />
            <SearchBar
              destinations={destinations.data ?? []}
              onSubmit={handleSubmit}
              isSubmitting={navigateMutation.isPending}
              language={bcp47}
              placeholder={qr.data?.eventSlug || params.get('event') === '1' ? 'Where to? Try a gate, stall, auditorium…' : PLACEHOLDERS[language]}
            />
          </div>
        )}

        {navigateMutation.isPending && (
          <div className="flex flex-col items-center gap-3 py-12">
            <Loader2 className="h-8 w-8 animate-spin" style={{ color: '#14b8a6' }} />
            <p className="text-sm font-medium" style={{ color: D.muted }}>Finding your route…</p>
          </div>
        )}

        {!route && qr.data && !navigateMutation.isPending && (
          <InitialView qr={qr.data} livePosition={liveMarker} />
        )}

        {route && !navigateMutation.isPending && (
          <RouteView
            venueId={venueId}
            response={route}
            currentFloorId={currentFloorId}
            onChangeFloor={setCurrentFloorId}
            onReset={reset}
            language={bcp47}
            livePosition={liveMarker}
            routeProgress={tracking.routeProgress}
          />
        )}

        {!fromLocationId && !qrCode && <DestinationsHelp venueId={venueId} />}
      </main>

      <ManualLocationModal
        open={showManualModal}
        onClose={() => setShowManualModal(false)}
        destinations={destinations.data ?? []}
        onSelect={(loc) => {
          // Keep ?qr / ?debug; only the origin changes.
          setParams((p) => {
            p.set('from', loc.id);
            return p;
          });
          if (loc.x != null && loc.y != null && loc.floorId) {
            tracking.anchor({ x: loc.x, y: loc.y, floorId: loc.floorId }, loc.name);
          }
        }}
      />
    </div>
  );
}

/* ─────────────────────────── plan image aspect ratios ───────────────────── */

// Loads each plan image once to learn its height/width ratio — used only when
// the admin hasn't set a real scale, so the fallback isn't a distorted square.
function usePlanAspects(urls: Array<string | undefined>): Record<string, number> {
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const key = urls.filter(Boolean).sort().join('|');
  useEffect(() => {
    for (const url of key ? key.split('|') : []) {
      if (aspects[url] != null) continue;
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0) {
          setAspects((a) => ({ ...a, [url]: img.naturalHeight / img.naturalWidth }));
        }
      };
      img.src = url;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return aspects;
}

/* ─────────────────────────── TrackingBanner ─────────────────────────────── */

type Tracking = ReturnType<typeof useIndoorPositioning>;

function TrackingBanner({
  tracking, hasRoute, awaitingFloorName, debugMode, scaleIsReal, scaleFor, onPickRoom, onReroute, eventMode = false,
}: {
  eventMode?: boolean;
  tracking: Tracking;
  hasRoute: boolean;
  awaitingFloorName?: string;
  debugMode: boolean;
  scaleIsReal: boolean;
  scaleFor: (floorId: string) => FloorScale;
  onPickRoom: () => void;
  onReroute: () => void;
}) {
  const [showDebug, setShowDebug] = useState(false);
  const [speechOn, setSpeechOn] = useState(true);
  const {
    status, anchorLabel, stepCount, accuracyM, routeProgress, direction, followingRoute,
    alignment, phoneBearing, routeBearing, compassReliable, isWalking, turnHint,
  } = tracking;

  const tone = {
    teal:  { bg: 'rgba(20,184,166,0.10)', border: 'rgba(20,184,166,0.30)', text: '#5eead4', dot: '#2dd4bf' },
    blue:  { bg: 'rgba(59,130,246,0.10)', border: 'rgba(59,130,246,0.30)', text: '#93c5fd', dot: '#60a5fa' },
    amber: { bg: 'rgba(245,158,11,0.10)', border: 'rgba(245,158,11,0.30)', text: '#fcd34d', dot: '#fbbf24' },
    red:   { bg: 'rgba(239,68,68,0.14)',  border: 'rgba(239,68,68,0.50)',  text: '#fca5a5', dot: '#f87171' },
  };
  const btn = 'shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors';

  let t = tone.teal;
  let message: string;
  let actions: ReactNode = null;

  switch (status) {
    case 'NO_ANCHOR':
      t = tone.amber;
      message = eventMode
        ? "We don't know where you are yet. Pick the place you're at."
        : "We don't know where you are yet. Scan the QR code near you, or pick your room.";
      actions = <button className={btn} style={{ background: '#f59e0b', color: '#0f172a' }} onClick={onPickRoom}>{eventMode ? 'Pick my spot' : 'Select room'}</button>;
      break;
    case 'READY':
      message = tracking.gpsLive
        ? `GPS is following you (±${tracking.gpsAccuracyM} m). Start live tracking to add step-by-step tracking (PDR) — smoother and works where GPS is weak.`
        : `You are at ${anchorLabel ?? 'your starting point'}. Start live tracking when you begin walking — your steps move the dot (PDR).`;
      actions = (
        <button className={btn} style={{ background: '#14b8a6', color: '#0f172a' }} onClick={() => void tracking.startTracking()}>
          ▶ Start live tracking
        </button>
      );
      break;
    case 'STARTING':
      t = tone.blue;
      message = 'Starting motion sensors…';
      break;
    case 'TRACKING':
      message = `Live tracking · ${tracking.gpsLive ? 'GPS + steps' : 'steps (PDR)'} · ${stepCount} step${stepCount === 1 ? '' : 's'} · ±${accuracyM} m`;
      actions = <button className={btn} style={{ background: 'rgba(255,255,255,0.08)', color: '#cbd5e1' }} onClick={tracking.stopTracking}>Stop</button>;
      break;
    case 'SENSORS_UNAVAILABLE':
      t = tone.amber;
      message = tracking.gpsLive
        ? `No motion sensors here — following you by GPS only (±${tracking.gpsAccuracyM} m).`
        : 'This device has no motion sensors — open this page on your phone for live tracking. You can still tick steps manually.';
      break;
    case 'PERMISSION_DENIED':
      t = tone.amber;
      message = 'Motion access was blocked. Allow "Motion & Orientation" for this site in your browser settings, then retry.';
      actions = <button className={btn} style={{ background: '#f59e0b', color: '#0f172a' }} onClick={() => void tracking.startTracking()}>Retry</button>;
      break;
  }

  // ── Direction warnings ───────────────────────────────────────────────
  const live = hasRoute && status === 'TRACKING';
  const wrongWay = live && !followingRoute && direction === 'WRONG_WAY';
  const sideways = live && !followingRoute && direction === 'SIDEWAYS';
  const missedTurn = live && !followingRoute && direction === 'MISSED_TURN';
  const wrongTurn = live && !followingRoute && direction === 'WRONG_TURN';
  const missedTurnText = `You missed the turn — go back and turn ${turnHint ?? 'onto the blue line'}.`;
  const wrongTurnText = turnHint
    ? `Wrong turn — the route turns ${turnHint} here. Go back to the blue line.`
    : 'Wrong turn — go back to the blue line.';
  // Standing still but pointing away from the route — warn before the first wrong step.
  const facingAway =
    live && followingRoute && !isWalking && compassReliable &&
    phoneBearing != null && routeBearing != null &&
    Math.abs(angleDiff(phoneBearing, routeBearing)) > 90;
  // The route-aligned gyroscope keeps tracking going without a usable compass,
  // so compass problems only need the patient's attention when it isn't.
  const gyroCarrying = tracking.headingSource === 'gyro';
  const needsAlignment = live && alignment == null && !awaitingFloorName && !gyroCarrying;
  const noCompass = live && tracking.heading == null && stepCount > 0 && !needsAlignment && !gyroCarrying;
  const unreliableCompass = live && tracking.heading != null && alignment != null && !compassReliable && !gyroCarrying;

  // Speak wrong-direction / off-route alerts, not just show them — re-announce
  // every 15s while it's still true so a patient not looking at the screen
  // still hears it. Skips the very first render so nothing speaks on mount.
  const lastSpokenRef = useRef<{ kind: string; at: number } | null>(null);
  useEffect(() => {
    if (!speechOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const kind = wrongWay ? 'wrong' : missedTurn ? 'missed' : wrongTurn ? 'wrongTurn' : sideways ? 'sideways' : null;
    if (!kind) {
      lastSpokenRef.current = null;
      return;
    }
    const now = Date.now();
    const prev = lastSpokenRef.current;
    if (prev && prev.kind === kind && now - prev.at < 15000) return;
    lastSpokenRef.current = { kind, at: now };
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(
        kind === 'wrong'
          ? 'Wrong direction. Please turn around.'
          : kind === 'missed'
            ? missedTurnText
            : kind === 'wrongTurn'
              ? wrongTurnText
              : "You're leaving the route. Head back to the path.",
      );
      window.speechSynthesis.speak(utterance);
    } catch {
      /* speech synthesis not available on this device */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrongWay, sideways, missedTurn, wrongTurn, speechOn]);

  const reroute = routeProgress?.offRoute ? (
    <button className={btn} style={{ background: '#f59e0b', color: '#0f172a' }} onClick={onReroute}>Re-route from here</button>
  ) : null;

  const pos = tracking.position;
  const scale = pos ? scaleFor(pos.floorId) : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-sm"
        style={{ background: t.bg, borderColor: t.border, color: t.text }}>
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${status === 'TRACKING' ? 'animate-pulse' : ''}`} style={{ background: t.dot }} />
          <span>{message}</span>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {live && (
            <button className={btn} style={{ background: speechOn ? '#6366f1' : 'rgba(255,255,255,0.08)', color: speechOn ? '#fff' : '#94a3b8' }}
              onClick={() => setSpeechOn((v) => !v)} title="Toggle spoken direction alerts">
              {speechOn ? '🔊' : '🔇'}
            </button>
          )}
          {debugMode && pos && (
            <button className={btn} style={{ background: '#6366f1', color: '#fff' }} onClick={() => tracking.simulateStep(STRIDE_M, routeBearing ?? undefined)} title="Debug: one step along the route (W). Arrow keys = one step up/right/down/left on the plan.">
              +1 step
            </button>
          )}
          {debugMode && (
            <button className={btn} style={{ background: showDebug ? '#6366f1' : '#1e293b', color: showDebug ? '#fff' : '#cbd5e1' }} onClick={() => setShowDebug((v) => !v)}>
              Debug
            </button>
          )}
          {status !== 'NO_ANCHOR' && (
            <button onClick={onPickRoom} className="shrink-0 text-xs underline" style={{ color: '#94a3b8' }}>Change</button>
          )}
        </div>
      </div>

      {wrongWay && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-bold"
          style={{ background: tone.red.bg, borderColor: tone.red.border, color: tone.red.text }}>
          <span>⚠ Wrong direction — turn around. Your route goes the other way.</span>
          {reroute}
        </div>
      )}

      {(missedTurn || wrongTurn) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-bold"
          style={{ background: tone.red.bg, borderColor: tone.red.border, color: tone.red.text }}>
          <span>⚠ {missedTurn ? missedTurnText : wrongTurnText}</span>
          {reroute}
        </div>
      )}

      {sideways && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold"
          style={{ background: tone.amber.bg, borderColor: tone.amber.border, color: tone.amber.text }}>
          <span>You're leaving the route — head back to the blue line.</span>
          {reroute}
        </div>
      )}

      {facingAway && !wrongWay && (
        <div className="rounded-xl border px-4 py-2.5 text-xs font-semibold"
          style={{ background: tone.blue.bg, borderColor: tone.blue.border, color: tone.blue.text }}>
          ↻ Your route goes the other way — turn around before you start walking.
        </div>
      )}

      {needsAlignment && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-sm font-bold"
          style={{ background: tone.amber.bg, borderColor: tone.amber.border, color: tone.amber.text }}>
          <span>
            {tracking.heading != null
              ? "Direction can't be checked yet — point the top of your phone along the blue route line (the way you'll walk first), then tap OK."
              : "Waiting for your phone's compass — point it along the blue route line, then tap OK once it's ready. Until then, wrong-direction warnings are off."}
          </span>
          <button className={btn} style={{ background: '#f59e0b', color: '#0f172a' }} disabled={tracking.heading == null}
            onClick={() => {
              if (tracking.calibrateToRoute()) toast.success('Direction set — you\'ll be warned if you walk the wrong way.');
            }}>
            OK
          </button>
        </div>
      )}

      {noCompass && (
        <p className="px-1 text-[11px]" style={{ color: '#64748b' }}>
          This phone isn't sharing its compass, so wrong-direction warnings are off.
        </p>
      )}
      {unreliableCompass && (
        <p className="px-1 text-[11px]" style={{ color: '#64748b' }}>
          Compass is unreliable here (metal or equipment nearby) — direction warnings are paused.
        </p>
      )}

      {hasRoute && awaitingFloorName && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold"
          style={{ background: tone.blue.bg, borderColor: tone.blue.border, color: tone.blue.text }}>
          <span>Take the lift or stairs to {awaitingFloorName}. Tap when you get there.</span>
          <button className={btn} style={{ background: '#3b82f6', color: '#fff' }} onClick={tracking.confirmFloorChange}>
            I'm on {awaitingFloorName}
          </button>
        </div>
      )}

      {!scaleIsReal && pos && (
        <p className="px-1 text-[11px]" style={{ color: '#64748b' }}>
          Distances on this floor are approximate — the {eventMode ? 'organisers haven\'t' : 'hospital hasn\'t'} set this floor plan's real size yet.
        </p>
      )}

      {debugMode && showDebug && (
        <div className="space-y-1 rounded-xl border p-3 font-mono text-[11px] backdrop-blur-md"
          style={{ background: 'rgba(2,6,23,0.9)', borderColor: 'rgba(99,102,241,0.4)', color: '#c7d2fe' }}>
          <div className="flex justify-between border-b pb-1 font-bold" style={{ borderColor: 'rgba(99,102,241,0.2)' }}>
            <span>LIVE TRACKING DEBUG</span>
            <span>STATUS: {status}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 pt-1">
            <p>Pos (fraction): {pos ? `${pos.x.toFixed(4)}, ${pos.y.toFixed(4)}` : '—'}</p>
            <p>Pos (m): {pos && scale ? toMetres(pos.x, pos.y, scale).map((v) => v.toFixed(1)).join(', ') : '—'}</p>
            <p>Floor scale: {scale ? `${scale.widthM.toFixed(1)} × ${scale.heightM.toFixed(1)} m ${scaleIsReal ? '(real)' : '(guess)'}` : '—'}</p>
            <p>Steps: {stepCount} · since anchor {tracking.metresSinceAnchor.toFixed(1)} m · last step {tracking.stepLengthM.toFixed(2)} m</p>
            <p>Direction from: {tracking.headingSource === 'gyro' ? 'gyroscope (route-aligned)' : tracking.headingSource === 'compass' ? 'compass + gyroscope' : tracking.headingSource === 'debug' ? 'debug key' : '—'}</p>
            <p>Compass: {tracking.heading != null ? `${tracking.heading.toFixed(0)}°` : 'n/a'}{compassReliable ? '' : ' (unreliable)'}</p>
            <p>Map north: {alignment === 'plan' ? 'from floor plan' : alignment === 'patient' ? 'set by tap' : 'not set'}</p>
            <p>Phone → plan: {phoneBearing != null ? `${phoneBearing.toFixed(0)}°` : '—'} · route: {routeBearing != null ? `${routeBearing.toFixed(0)}°` : '—'}</p>
            <p>Direction: {direction} · {followingRoute ? 'on route' : 'OFF route'}</p>
            <p>GPS: {tracking.gpsLive ? `fused · ±${tracking.gpsAccuracyM} m` : 'none'} · fused ±{accuracyM} m</p>
            <p>Route: {routeProgress ? `${routeProgress.progressM.toFixed(1)} / ${routeProgress.totalM.toFixed(1)} m` : 'none'}</p>
            <p>Passed waypoint: {routeProgress ? routeProgress.passedIndex : '—'}{routeProgress?.arrived ? ' (arrived)' : ''}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── InitialView ─────────────────────────────────── */

function InitialView({
  qr,
  livePosition,
}: {
  qr: NonNullable<ReturnType<typeof useResolveQr>['data']>;
  livePosition: LiveMarkerInput | null;
}) {
  const floor: RouteFloor = {
    id: qr.floorId, name: qr.floorName, order: qr.floorOrder,
    ...(qr.floorWidthMeters != null ? { widthMeters: qr.floorWidthMeters } : {}),
    ...(qr.floorHeightMeters != null ? { heightMeters: qr.floorHeightMeters } : {}),
    ...(qr.floorPlanUrl ? { planUrl: qr.floorPlanUrl } : {}),
    ...(qr.floorPlanUpHeadingDeg != null ? { planUpHeadingDeg: qr.floorPlanUpHeadingDeg } : {}),
    ...(qr.floorGeoLat != null && qr.floorGeoLng != null
      ? { geoLat: qr.floorGeoLat, geoLng: qr.floorGeoLng }
      : {}),
  };
  const waypoints: RouteWaypoint[] = [{
    locationId: qr.locationId, name: qr.locationName,
    type: 'Entrance', x: qr.locationX, y: qr.locationY, floorId: qr.floorId,
  }];
  const vectorMap = useVectorMap(qr.venueId, qr.floorId);

  // Same units as the map (fractions) — only shown when on this floor.
  const livePos = livePosition && livePosition.floorId === floor.id
    ? { ...livePosition, floor: floor.order }
    : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border px-4 py-3"
        style={{ background: 'rgba(20,184,166,0.08)', borderColor: 'rgba(20,184,166,0.25)' }}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
          style={{ background: '#14b8a6' }}>
          <Navigation className="h-4 w-4 text-white" />
        </span>
        <div>
          <p className="text-xs font-semibold" style={{ color: '#14b8a6' }}>You are here</p>
          <p className="text-base font-bold" style={{ color: '#e2e8f0' }}>{qr.locationName}</p>
        </div>
      </div>
      <VenueMapViews
        venueId={qr.venueId}
        overlay={{
          floor,
          origin: { x: qr.locationX, y: qr.locationY },
          live: livePos ? { x: livePos.x, y: livePos.y } : null,
        }}
      >
        <SchematicMap floor={floor} waypoints={waypoints} showOrigin animate={false} livePosition={livePos}
          vectorMap={vectorMap.data ?? null} />
      </VenueMapViews>
      <p className="text-center text-sm" style={{ color: D.muted }}>
        Type or speak your destination above — try a department, doctor, or service.
      </p>
    </div>
  );
}

/* ─────────────────────────── RouteView ───────────────────────────────────── */

function RouteView({
  venueId, response, currentFloorId, onChangeFloor, onReset, language = 'en-US', livePosition, routeProgress,
}: {
  venueId: string | undefined;
  response: NavigateResponse;
  currentFloorId: string | null;
  onChangeFloor: (id: string) => void;
  onReset: () => void;
  language?: string;
  livePosition: LiveMarkerInput | null;
  routeProgress: RouteProgress | null;
}) {
  const route = response.route;
  const [showMobileMap, setShowMobileMap] = useState(false);
  const [showPhotoPreview, setShowPhotoPreview] = useState(false);
  // Start at 0 — the 'start' step is auto-completed (user is already there)
  const [completedStepIndex, setCompletedStepIndex] = useState(0);

  const handleCompleteStep = (idx: number) => {
    setCompletedStepIndex(idx);
    // Auto-switch floor when a lift or stairs step is marked done
    const step = route.steps[idx];
    if (step?.type === 'lift' || step?.type === 'stairs') {
      const toWp = route.waypoints.find((w) => w.locationId === step.toLocationId);
      if (toWp?.floorId) onChangeFloor(toWp.floorId);
    }
  };
  const orderedFloors = useMemo(() => orderFloors(route.floors, route.floorSequence), [route]);
  const activeFloor = orderedFloors.find((f) => f.id === currentFloorId) ?? orderedFloors[0];

  // Waypoint index each step leads to, matched in route order (ids can repeat).
  const stepTargetIndex = useMemo(() => {
    let cursor = 0;
    return route.steps.map((s) => {
      if (!s.toLocationId) return null;
      for (let i = cursor; i < route.waypoints.length; i += 1) {
        if (route.waypoints[i]!.locationId === s.toLocationId) {
          cursor = i;
          return i;
        }
      }
      return null;
    });
  }, [route]);

  // Tick steps off from REAL progress along the route (never from time passing).
  useEffect(() => {
    if (!routeProgress) return;
    let target = completedStepIndex;
    stepTargetIndex.forEach((wpIdx, i) => {
      if (i > target && wpIdx != null && wpIdx <= routeProgress.passedIndex) target = i;
    });
    if (routeProgress.arrived) target = route.steps.length - 1;
    if (target > completedStepIndex) {
      handleCompleteStep(target);
      if (target === route.steps.length - 1) {
        toast.success(`🎉 You have arrived at ${response.destination.name}!`, { duration: 5000 });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeProgress]);

  const originFloorId = route.waypoints[0]?.floorId;
  const destinationFloorId = [...route.waypoints]
    .reverse()
    .find((w) => w.locationId === route.toLocationId)?.floorId
    ?? orderedFloors.at(-1)?.id;
  const isMultiFloor = orderedFloors.length > 1;

  const floorGraph = useFloorGraph(venueId, activeFloor?.id);
  const vectorMap = useVectorMap(venueId, activeFloor?.id);
  const destPhotos = response.destination.photos ?? [];

  if (!activeFloor) return null;

  // Same units as the map (fractions) — only shown when on the displayed floor.
  const scaledLivePos = livePosition && livePosition.floorId === activeFloor.id
    ? { ...livePosition, floor: activeFloor.order }
    : null;

  const mapShared = {
    venueId, route, activeFloor, floorGraph: floorGraph.data, vectorMap: vectorMap.data ?? null,
    completedStepIndex, livePosition: scaledLivePos,
  };
  const inlineMapPanel = <MapPanel {...mapShared} onExpand={() => setShowMobileMap(true)} />;
  const mapPanel       = <MapPanel {...mapShared} />;

  return (
    <>
      {/* ── Desktop: side-by-side (lg+) ────────────────────────────────── */}
      <div className="hidden lg:grid lg:grid-cols-2 lg:gap-6 lg:items-start">

        {/* Left — search already rendered above; steps here */}
        <div className="space-y-4">
          <RouteHeader destination={response.destination.name} onReset={onReset} />
          {destPhotos.length > 0 && <DestinationPhotos photos={destPhotos} name={response.destination.name} />}
          <TurnByTurnPanel
            steps={route.steps}
            totalDistanceM={route.totalDistanceM}
            estimatedMinutes={route.estimatedMinutes}
            completedStepIndex={completedStepIndex}
            onCompleteStep={handleCompleteStep}
            language={language}
          />
        </div>

        {/* Right — map, always visible */}
        <div className="sticky top-20 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: D.muted }}>
              Route map
            </p>
            {isMultiFloor && (
              <FloorSwitcher
                floors={orderedFloors}
                current={activeFloor.id}
                onChange={onChangeFloor}
                originFloorId={originFloorId}
                destinationFloorId={destinationFloorId}
              />
            )}
          </div>
          {isMultiFloor && (
            <FloorBreadcrumb floors={orderedFloors} />
          )}
          {mapPanel}
        </div>
      </div>

      {/* ── Mobile: stacked (< lg) ─────────────────────────────────────── */}
      <div className="space-y-4 lg:hidden">
        <RouteHeader destination={response.destination.name} onReset={onReset} />

        {/* Inline map — expand icon inside map opens fullscreen */}
        {inlineMapPanel}

        {destPhotos.length > 0 && <DestinationPhotos photos={destPhotos} name={response.destination.name} />}

        <TurnByTurnPanel
          steps={route.steps}
          totalDistanceM={route.totalDistanceM}
          estimatedMinutes={route.estimatedMinutes}
          completedStepIndex={completedStepIndex}
          onCompleteStep={handleCompleteStep}
          language={language}
        />
      </div>

      {/* ── Mobile full-screen map overlay ─────────────────────────────── */}
      {showMobileMap && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="relative h-full">
            <MapPanel {...mapShared} fullscreen />

            {/* Preview pill — top-left, only when destination has photos and preview not open */}
            {destPhotos.length > 0 && !showPhotoPreview && (
              <button
                onClick={() => setShowPhotoPreview(true)}
                className="fixed left-3 top-3 z-[60] flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-sm font-semibold backdrop-blur-md"
                style={{ background: 'rgba(11,18,33,0.88)', borderColor: 'rgba(20,184,166,0.45)', color: '#14b8a6' }}
                aria-label="Show destination preview"
              >
                <Camera className="h-4 w-4" />
                Preview
              </button>
            )}

            {/* Close map — top-right */}
            {!showPhotoPreview && (
              <button
                onClick={() => setShowMobileMap(false)}
                className="fixed right-3 top-3 z-[60] flex h-10 w-10 items-center justify-center rounded-full border backdrop-blur-md"
                style={{ background: 'rgba(11,18,33,0.88)', borderColor: D.border, color: '#94a3b8' }}
                aria-label="Close map"
              >
                <X className="h-5 w-5" />
              </button>
            )}

            {/* Floor switcher — right-side vertical pill panel */}
            {isMultiFloor && !showPhotoPreview && (
              <div
                className="fixed right-3 top-16 z-[60] flex flex-col gap-0.5 rounded-2xl border p-1.5 backdrop-blur-md"
                style={{ background: 'rgba(11,18,33,0.88)', borderColor: D.border }}
              >
                {orderedFloors.map(f => {
                  const isActive = f.id === activeFloor.id;
                  const isOrigin = f.id === originFloorId;
                  const isDest   = f.id === destinationFloorId;
                  return (
                    <button
                      key={f.id}
                      onClick={() => onChangeFloor(f.id)}
                      className="flex flex-col items-center rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
                      style={{
                        minWidth: 72,
                        background: isActive ? 'rgba(66,133,244,0.20)' : 'transparent',
                        color: isActive ? '#60a5fa' : '#94a3b8',
                        border: `1px solid ${isActive ? 'rgba(66,133,244,0.45)' : 'transparent'}`,
                      }}
                    >
                      <span>{f.name}</span>
                      {(isOrigin || isDest) && (
                        <span
                          className="mt-0.5 text-[9px] font-semibold leading-none"
                          style={{ color: isOrigin ? '#14b8a6' : '#ef4444' }}
                        >
                          {isOrigin && isDest ? '● You + Dest' : isOrigin ? '● You' : '● Dest'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Photo preview panel — slides over the map */}
            {showPhotoPreview && (
              <InMapPhotoPanel
                photos={destPhotos}
                name={response.destination.name}
                onBack={() => setShowPhotoPreview(false)}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}

/* ─────────────────────────── MapPanel ───────────────────────────────────── */

function MapPanel({
  venueId, route, activeFloor, floorGraph, vectorMap, onExpand, fullscreen, completedStepIndex, livePosition,
}: {
  venueId: string | undefined;
  route: NavigateResponse['route'];
  activeFloor: RouteFloor;
  floorGraph: { locations: import('@/lib/api/publicNav').GraphLocation[]; edges: import('@/lib/api/publicNav').GraphEdge[] } | undefined;
  vectorMap: import('@/lib/api/publicNav').VectorMap | null;
  onExpand?: () => void;
  fullscreen?: boolean;
  completedStepIndex: number;
  livePosition: LiveMarker | null;
}) {
  // Same route, drawn on the floor plan laid over Google Maps.
  const onFloor = route.waypoints.filter((w) => w.floorId === activeFloor.id);
  const first = route.waypoints[0];
  const last = route.waypoints[route.waypoints.length - 1];
  const overlay = {
    floor: activeFloor,
    route: onFloor.map((w) => ({ x: w.x, y: w.y })),
    origin: first?.floorId === activeFloor.id ? { x: first.x, y: first.y } : null,
    destination: last?.floorId === activeFloor.id ? { x: last.x, y: last.y } : null,
    live: livePosition ? { x: livePosition.x, y: livePosition.y } : null,
  };

  return (
    <VenueMapViews venueId={venueId} fullscreen={fullscreen} overlay={overlay}>
    <SchematicMap
      floor={activeFloor}
      waypoints={route.waypoints}
      floors={route.floors}
      showOrigin={activeFloor.id === route.waypoints[0]?.floorId}
      destinationLocationId={route.toLocationId}
      steps={route.steps}
      graphLocations={floorGraph?.locations}
      graphEdges={floorGraph?.edges}
      vectorMap={vectorMap}
      onExpand={onExpand}
      fullscreen={fullscreen}
      completedStepIndex={completedStepIndex}
      livePosition={livePosition}
    />
    </VenueMapViews>
  );
}

/* ─────────────────────────── RouteHeader ────────────────────────────────── */

function RouteHeader({ destination, onReset }: { destination: string; onReset: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="shrink-0 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide"
          style={{ background: '#14b8a6', color: '#fff' }}>
          Route
        </span>
        <span className="truncate text-base font-bold" style={{ color: D.text }}>
          to {destination}
        </span>
      </div>
      <button onClick={onReset}
        className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors hover:bg-white/5"
        style={{ color: D.muted }}>
        <RotateCcw className="h-3.5 w-3.5" />
        New search
      </button>
    </div>
  );
}

/* ─────────────────────────── DestinationPhotos ─────────────────────────── */

function DestinationPhotos({
  photos,
  name,
}: {
  photos: Array<{ publicId: string; fileUrl: string }>;
  name: string;
}) {
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);

  const prev = () => setActive((i) => (i - 1 + photos.length) % photos.length);
  const next = () => setActive((i) => (i + 1) % photos.length);

  return (
    <>
      <div className="flex flex-col gap-2 rounded-2xl border overflow-hidden"
        style={{ borderColor: 'rgba(20,184,166,0.2)', background: 'rgba(13,61,58,0.35)' }}>

        {/* Header */}
        <div className="flex items-center gap-2 px-4 pt-3">
          <Camera className="h-3.5 w-3.5 shrink-0" style={{ color: '#14b8a6' }} />
          <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: '#14b8a6' }}>
            Destination Preview
          </span>
          <span className="ml-auto truncate text-xs" style={{ color: '#64748b' }}>{name}</span>
        </div>

        {/* Main photo */}
        <div className="relative mx-3 overflow-hidden rounded-xl" style={{ aspectRatio: '16/9' }}>
          <img
            key={photos[active]?.publicId}
            src={photos[active]?.fileUrl}
            alt={`${name} photo ${active + 1}`}
            className="h-full w-full object-cover"
            style={{ transition: 'opacity 0.2s' }}
          />

          {/* Expand button — top-right */}
          <button
            onClick={() => setLightbox(true)}
            className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg backdrop-blur-md transition-opacity"
            style={{ background: 'rgba(0,0,0,0.55)', color: '#e2e8f0' }}
            aria-label="View full photo"
          >
            <Maximize2 className="h-4 w-4" />
          </button>

          {/* Counter — bottom-right */}
          {photos.length > 1 && (
            <div className="absolute bottom-2 right-2 rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ background: 'rgba(0,0,0,0.55)', color: '#e2e8f0' }}>
              {active + 1} / {photos.length}
            </div>
          )}
        </div>

        {/* Thumbnail strip — horizontal scroll, always shown */}
        <div className="flex gap-2 overflow-x-auto px-3 pb-3" style={{ scrollbarWidth: 'none' }}>
          {photos.map((p, i) => (
            <button
              key={p.publicId}
              onClick={() => setActive(i)}
              className="shrink-0 overflow-hidden rounded-lg transition-all"
              style={{
                width: 60, height: 60,
                outline: i === active ? '2px solid #14b8a6' : '2px solid transparent',
                outlineOffset: 1,
                opacity: i === active ? 1 : 0.5,
              }}
            >
              <img src={p.fileUrl} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      </div>

      {/* ── Fullscreen lightbox ─────────────────────────────────────────── */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.96)' }}
          onClick={() => setLightbox(false)}
        >
          {/* Full image — object-contain so nothing is cropped */}
          <img
            src={photos[active]?.fileUrl}
            alt={`${name} photo ${active + 1}`}
            className="max-h-full max-w-full object-contain"
            style={{ padding: '3rem 1rem' }}
            onClick={(e) => e.stopPropagation()}
          />

          {/* Close */}
          <button
            onClick={() => setLightbox(false)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Prev / Next — only when multiple photos */}
          {photos.length > 1 && (
            <>
              <button
                onClick={(e) => { e.stopPropagation(); prev(); }}
                className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full backdrop-blur-md"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
                aria-label="Previous photo"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); next(); }}
                className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full backdrop-blur-md"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
                aria-label="Next photo"
              >
                <ChevronRight className="h-6 w-6" />
              </button>

              {/* Counter pill at bottom */}
              <div
                className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm font-semibold"
                style={{ background: 'rgba(255,255,255,0.15)', color: '#e2e8f0' }}
              >
                {active + 1} / {photos.length}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

/* ─────────────────────────── InMapPhotoPanel ───────────────────────────── */

function InMapPhotoPanel({
  photos,
  name,
  onBack,
}: {
  photos: Array<{ publicId: string; fileUrl: string }>;
  name: string;
  onBack: () => void;
}) {
  const [active, setActive] = useState(0);
  const [lightbox, setLightbox] = useState(false);

  const prev = () => setActive((i) => (i - 1 + photos.length) % photos.length);
  const next = () => setActive((i) => (i + 1) % photos.length);

  return (
    <div className="fixed inset-0 z-[70] flex flex-col" style={{ background: D.bg }}>

      {/* Header */}
      <div className="flex shrink-0 items-center gap-2 px-3 py-3"
        style={{ borderBottom: `1px solid ${D.border}` }}>
        <button
          onClick={onBack}
          className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold"
          style={{ background: 'rgba(255,255,255,0.07)', color: '#94a3b8' }}
        >
          <ChevronLeft className="h-5 w-5" />
          Map
        </button>
        <p className="min-w-0 flex-1 truncate text-center text-sm font-semibold" style={{ color: D.text }}>
          {name}
        </p>
        {/* Spacer keeps the title visually centred — no close button here so
            users don't accidentally exit the fullscreen map */}
        <div className="w-16 shrink-0" />
      </div>

      {/* Main photo area */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4">
        <img
          key={photos[active]?.publicId}
          src={photos[active]?.fileUrl}
          alt={`${name} photo ${active + 1}`}
          className="max-h-full max-w-full rounded-xl object-contain"
          style={{ transition: 'opacity 0.2s' }}
        />

        {/* Expand to full lightbox */}
        <button
          onClick={() => setLightbox(true)}
          className="absolute right-6 top-6 flex h-8 w-8 items-center justify-center rounded-lg backdrop-blur-md"
          style={{ background: 'rgba(0,0,0,0.55)', color: '#e2e8f0' }}
          aria-label="Full screen"
        >
          <Maximize2 className="h-4 w-4" />
        </button>

        {/* Prev / Next */}
        {photos.length > 1 && (
          <>
            <button
              onClick={prev}
              className="absolute left-2 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full"
              style={{ background: 'rgba(255,255,255,0.10)', color: '#e2e8f0' }}
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              onClick={next}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full"
              style={{ background: 'rgba(255,255,255,0.10)', color: '#e2e8f0' }}
            >
              <ChevronRight className="h-6 w-6" />
            </button>
            <div
              className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full px-3 py-0.5 text-xs font-semibold"
              style={{ background: 'rgba(0,0,0,0.55)', color: '#e2e8f0' }}
            >
              {active + 1} / {photos.length}
            </div>
          </>
        )}
      </div>

      {/* Thumbnail strip */}
      {photos.length > 1 && (
        <div
          className="flex shrink-0 gap-2 overflow-x-auto px-4 py-3"
          style={{ borderTop: `1px solid ${D.border}`, scrollbarWidth: 'none' }}
        >
          {photos.map((p, i) => (
            <button
              key={p.publicId}
              onClick={() => setActive(i)}
              className="shrink-0 overflow-hidden rounded-lg transition-all"
              style={{
                width: 60, height: 60,
                outline: i === active ? '2px solid #14b8a6' : '2px solid transparent',
                outlineOffset: 1,
                opacity: i === active ? 1 : 0.5,
              }}
            >
              <img src={p.fileUrl} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Full lightbox within panel */}
      {lightbox && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.96)' }}
          onClick={() => setLightbox(false)}
        >
          <img
            src={photos[active]?.fileUrl}
            alt=""
            className="max-h-full max-w-full object-contain"
            style={{ padding: '3rem 1rem' }}
            onClick={(e) => e.stopPropagation()}
          />
          <button
            onClick={() => setLightbox(false)}
            className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full"
            style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
          {photos.length > 1 && (
            <>
              <button
                onClick={(e) => { e.stopPropagation(); prev(); }}
                className="absolute left-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); next(); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full"
                style={{ background: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }}
              >
                <ChevronRight className="h-6 w-6" />
              </button>
              <div
                className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full px-4 py-1.5 text-sm font-semibold"
                style={{ background: 'rgba(255,255,255,0.15)', color: '#e2e8f0' }}
              >
                {active + 1} / {photos.length}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── FloorBreadcrumb ────────────────────────────── */

function FloorBreadcrumb({ floors }: { floors: RouteFloor[] }) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-4 py-2 text-xs font-medium"
      style={{ background: 'rgba(10,22,40,0.9)', borderBottom: `1px solid ${D.border}` }}>
      {floors.map((f, i) => (
        <span key={f.id} className="flex items-center gap-1.5">
          {i === 0 && <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: '#14b8a6' }} />}
          {i > 0 && <span style={{ color: '#334155' }}>→</span>}
          <span style={{ color: i === 0 ? '#14b8a6' : i === floors.length - 1 ? '#ef4444' : '#60a5fa' }}>
            {f.name}
          </span>
          {i === floors.length - 1 && <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: '#ef4444' }} />}
        </span>
      ))}
    </div>
  );
}

/* ─────────────────────────── helpers ────────────────────────────────────── */

function orderFloors(floors: RouteFloor[], sequence: string[]): RouteFloor[] {
  const byId: Record<string, RouteFloor> = Object.fromEntries(floors.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const ordered: RouteFloor[] = [];
  for (const id of sequence) {
    if (seen.has(id)) continue;
    const f = byId[id];
    if (!f) continue;
    seen.add(id);
    ordered.push(f);
  }
  for (const f of floors) {
    if (!seen.has(f.id)) ordered.push(f);
  }
  return ordered;
}

/* ─────────────────────────── LanguagePicker ─────────────────────────────── */

function LanguagePicker({ language, onChange }: { language: LangCode; onChange: (l: LangCode) => void }) {
  return (
    <select
      value={language}
      onChange={(e) => onChange(e.target.value as LangCode)}
      className="rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer focus:outline-none"
      style={{
        background: 'rgba(20,184,166,0.08)',
        color: '#14b8a6',
        border: '1px solid rgba(20,184,166,0.3)',
      }}
    >
      {LANGUAGES.map((l) => (
        <option key={l.code} value={l.code} style={{ background: '#0f1a2e', color: '#e2e8f0' }}>
          {l.label}
        </option>
      ))}
    </select>
  );
}

/* ─────────────────────────── static cards ───────────────────────────────── */

function ScanRequiredCard() {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border p-10 text-center"
      style={{ background: D.surface, borderColor: D.border }}>
      <span className="flex h-12 w-12 items-center justify-center rounded-full"
        style={{ background: 'rgba(20,184,166,0.12)', color: '#14b8a6' }}>
        <ScanSearch className="h-6 w-6" />
      </span>
      <div>
        <p className="text-base font-semibold" style={{ color: D.text }}>Scan a QR code to start</p>
        <p className="mt-1 text-sm" style={{ color: D.muted }}>
          QR codes at every entrance set your starting point automatically.
        </p>
      </div>
    </div>
  );
}

function DestinationsHelp({ venueId }: { venueId: string | undefined }) {
  const destinations = useDestinations(venueId);
  if (destinations.isLoading) return <Skeleton className="h-32 w-full rounded-xl" />;
  if (!destinations.data || destinations.data.length === 0) return null;
  return (
    <div className="rounded-2xl border p-4" style={{ background: D.surface, borderColor: D.border }}>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: '#14b8a6' }}>
        <Compass className="h-4 w-4" />
        Available destinations
      </div>
      <ul className="grid grid-cols-2 gap-1 text-sm md:grid-cols-3">
        {destinations.data.slice(0, 30).map((d) => (
          <li key={d.id} className="truncate" style={{ color: D.muted }}>{d.name}</li>
        ))}
      </ul>
    </div>
  );
}
