import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Award, Camera, CheckCircle2, ChevronRight, Download, Heart, Info, Loader2, LocateFixed, LogOut, MapPinned, Navigation, Radio, Search, Smartphone, Store, UserRound,
  type LucideIcon,
} from 'lucide-react';
import type { QrResolvedResponse } from '@destinofy/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useDestinations, useResolveQr } from '@/hooks/usePublicNav';
import { awardApi } from '@/lib/api/award';
import { useVisitorSession, visitorApi, type VisitorProfile } from '@/lib/api/visitor';
import QRCode from 'qrcode';
import { extractApiError } from '@/lib/api';
import { latLngToPlan, type PlanGeo } from '@/lib/geo';
import { EventBackdrop3D } from '@/components/event/EventBackdrop3D';
import { InstallAppCard } from '@/components/app/InstallApp';

// The visitor side of a festival. Scanning a QR opens:
//   1. the logo screen only while the QR is being read (no fixed splash);
//   2. the event home — five options popping up over a live 3D campus
//      (buildings, temple, the stall tents) that circles the visitor's
//      position, drawn at 50 % so the options stay readable.
// Routes: /v/:code (home), /v/:code/startups, /v/:code/award, /v/:code/me.

interface Ctx {
  qr: QrResolvedResponse;
  base: string;
  destinationHref: string;
  /** The signed-in visitor (the pages only render once signed in). */
  session: { token: string; visitor: VisitorProfile };
  signOut: () => void;
}

const SPLASH_MS = 1600; // logo loading-bar length
const C = {
  ink: '#04101f',
  teal: '#14b8a6',
  orange: '#f97316',
  text: '#f1f5f9',
  muted: '#94a3b8',
};

// ── live location ───────────────────────────────────────────────────────────

/** The visitor's position on the plan: GPS while it's on the campus, else the QR spot. */
function useLivePosition(qr: QrResolvedResponse | undefined) {
  const plan: PlanGeo | null = qr && qr.floorGeoLat != null && qr.floorGeoLng != null && qr.floorWidthMeters && qr.floorHeightMeters
    ? { lat: qr.floorGeoLat, lng: qr.floorGeoLng, widthM: qr.floorWidthMeters, heightM: qr.floorHeightMeters, headingDeg: qr.floorPlanUpHeadingDeg ?? 0 }
    : null;
  const [gps, setGps] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!plan || !('geolocation' in navigator)) return;
    let id: number | null = null;
    try {
      id = navigator.geolocation.watchPosition(
        (pos) => {
          const p = latLngToPlan(plan, pos.coords.latitude, pos.coords.longitude);
          // Only trust it on the campus map and when it's reasonably precise.
          setGps(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && pos.coords.accuracy < 80 ? p : null);
        },
        () => setGps(null),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
    } catch {
      /* not allowed here (e.g. http) — the QR spot is used */
    }
    return () => {
      if (id != null) navigator.geolocation.clearWatch(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.lat, plan?.lng, plan?.widthM, plan?.heightM, plan?.headingDeg]);
  const at = gps ?? (qr ? { x: qr.locationX, y: qr.locationY } : null);
  return { plan, at, live: Boolean(gps) };
}

// ── layout: backdrop + splash + header ──────────────────────────────────────

export function EventVisitorLayout() {
  const { code } = useParams<{ code: string }>();
  const qr = useResolveQr(code);
  const { plan, at, live } = useLivePosition(qr.data);
  const { session, signIn, signOut } = useVisitorSession(qr.data?.eventSlug);

  const ctx = useMemo<Ctx | null>(() => {
    if (!qr.data || !session) return null;
    const q = qr.data;
    return {
      qr: q,
      base: `/v/${q.code}`,
      destinationHref: `/n/${q.venueId}?from=${q.locationId}&qr=${q.code}`,
      session,
      signOut,
    };
  }, [qr.data, session, signOut]);

  if (qr.data && !qr.data.eventSlug) {
    // Not a festival QR: the normal route finder.
    return <Navigate to={`/n/${qr.data.venueId}?from=${qr.data.locationId}&qr=${qr.data.code}`} replace />;
  }

  return (
    <div className="relative min-h-[100dvh] overflow-x-hidden" style={{ background: C.ink, color: C.text }}>
      <ThemeStyles />
      <Aurora />
      {qr.data && plan && at && qr.data.floorPlanUrl && (
        <EventBackdrop3D venueId={qr.data.venueId} floorId={qr.data.floorId} plan={{ ...plan, url: qr.data.floorPlanUrl }} at={at} opacity={0.5} />
      )}
      {/* Soft vignette so the cards always read over the 3D */}
      <div className="pointer-events-none fixed inset-0" style={{ background: 'radial-gradient(120% 80% at 50% 30%, transparent 30%, rgba(4,16,31,0.75) 100%)' }} />

      {qr.isLoading ? (
        <Splash />
      ) : qr.data && qr.data.eventSlug && !session ? (
        <VisitorSignIn slug={qr.data.eventSlug} venueName={qr.data.venueName} onSignedIn={signIn} />
      ) : qr.isError || !ctx ? (
        <div className="relative z-10 flex min-h-[100dvh] flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-lg font-bold">Couldn't read this QR</p>
          <p className="text-sm" style={{ color: C.muted }}>{qr.isError ? extractApiError(qr.error).message : 'Please scan again.'}</p>
        </div>
      ) : (
        <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-md flex-col px-4 pb-8">
          <header className="flex items-center justify-between py-4">
            <Link to={ctx.base} className="flex items-center gap-2" style={{ textShadow: '0 1px 8px rgba(4,16,31,0.95)' }}>
              <img src="/logo-sm.png" alt="" className="h-9 w-9 rounded-xl object-contain" />
              <div className="leading-tight">
                <p className="text-sm font-extrabold tracking-tight">DestinofyAI</p>
                <p className="text-[10px] font-medium" style={{ color: C.muted }}>Destinofy AI Pvt Ltd</p>
              </div>
            </Link>
            <span className="flex items-center gap-1.5">
              {live && <Radio className="h-3.5 w-3.5 dfy-blink" style={{ color: C.teal }} aria-label="Live location on" />}
              <Link to={`${ctx.base}/me`} className="flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-[11px] font-bold"
                style={{ background: 'rgba(15,23,42,0.7)', border: '1px solid rgba(148,163,184,0.25)', backdropFilter: 'blur(8px)' }}>
                <span className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black" style={{ background: C.teal, color: '#04101f' }}>
                  {ctx.session.visitor.name.trim().charAt(0).toUpperCase()}
                </span>
                {ctx.session.visitor.name.trim().split(/\s+/)[0]}
              </Link>
            </span>
          </header>
          <Suspense fallback={null}>
            <Outlet context={ctx} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function Splash() {
  return (
    <div className="relative z-10 flex min-h-[100dvh] flex-col items-center justify-center gap-5 px-6 text-center">
      <div className="relative flex h-40 w-40 items-center justify-center">
        <span className="dfy-ring absolute inset-0 rounded-full" />
        <span className="absolute inset-3 rounded-full" style={{ background: C.ink }} />
        <img src="/logo.png" alt="DestinofyAI" className="dfy-logo relative h-24 w-24 object-contain" />
      </div>
      <div className="dfy-rise" style={{ animationDelay: '0.35s' }}>
        <p className="text-3xl font-black tracking-tight">
          Destinofy<span style={{ color: C.teal }}>AI</span>
        </p>
        <p className="mt-1 text-xs font-semibold uppercase tracking-[0.3em]" style={{ color: C.muted }}>
          Destinofy AI Pvt Ltd
        </p>
      </div>
      <div className="dfy-rise mt-2 h-1 w-40 overflow-hidden rounded-full" style={{ animationDelay: '0.6s', background: 'rgba(148,163,184,0.2)' }}>
        <span className="dfy-load block h-full rounded-full" style={{ background: `linear-gradient(90deg, ${C.teal}, ${C.orange})` }} />
      </div>
    </div>
  );
}

// ── home: get my destination + four options ──────────────────────────────────────────────────

type Place = { id: string; name: string };
const clean = (n: string) => n.replace(/\s+/g, ' ').trim();

/**
 * The visitor dashboard: "Get my destination" — then
 *   1. where are you?  — pick the place;
 *   2. where to?       — type it or pick it;
 *   3. the map opens showing the whole route —
 * plus the award, about you, startup details and event photos.
 */
export function EventHomePage() {
  const { qr } = useOutletContext<Ctx>();
  const navigate = useNavigate();
  const places = (useDestinations(qr.venueId).data ?? []).filter((p) => p.name.trim());
  const [step, setStep] = useState<'home' | 'from' | 'to'>('home');
  const [from, setFrom] = useState<Place | null>(null);
  const { base } = useOutletContext<Ctx>();
  const options: Option[] = [
    { title: "People's choice startup award", caption: 'Vote for your favourite startup', icon: Award, to: `${base}/award`, hue: ['#eab308', C.orange] },
    { title: 'About you', caption: 'Your name & contact for the festival', icon: UserRound, to: `${base}/me`, hue: ['#3b82f6', C.teal] },
    { title: 'Startup details', caption: 'Stalls, startups & where to find them', icon: Store, to: `${base}/startups`, hue: [C.orange, '#facc15'] },
    { title: 'Event photos', caption: 'A selfie finds every photo of you', icon: Camera, to: `/e/${qr.eventSlug}/photos`, hue: ['#a855f7', '#ec4899'] },
  ];

  const finish = (to: string) => {
    if (!from || !to.trim()) return;
    navigate(`/n/${qr.venueId}?from=${from.id}&to=${encodeURIComponent(to.trim())}${qr.eventSlug ? '&event=1' : ''}`);
  };

  if (step === 'from') {
    return (
      <FromStep
        places={places}
        onBack={() => setStep('home')}
        onPick={(p) => {
          setFrom(p);
          setStep('to');
        }}
      />
    );
  }
  if (step === 'to' && from) {
    return <ToStep from={from} places={places.filter((p) => p.id !== from.id)} onChangeFrom={() => setStep('from')} onGo={finish} />;
  }

  return (
    <main className="flex flex-1 flex-col">
      <section className="dfy-rise mb-6 mt-2" style={{ textShadow: '0 2px 12px rgba(4,16,31,0.95), 0 0 2px rgba(4,16,31,0.9)' }}>
        <p className="text-xs font-bold uppercase tracking-[0.25em]" style={{ color: C.orange }}>Vadodara Startup Festival</p>
        <h1 className="mt-1 text-[28px] font-black leading-tight tracking-tight">
          Welcome to <span className="dfy-shine" style={{ filter: 'drop-shadow(0 2px 6px rgba(4,16,31,0.9))', textShadow: 'none' }}>{qr.venueName}</span>
        </h1>
      </section>
      <button
        type="button"
        onClick={() => setStep('from')}
        className="dfy-pop dfy-card group relative overflow-hidden rounded-[28px] p-[2px] text-left"
        style={{ animationDelay: '0.12s', background: `linear-gradient(135deg, ${C.teal}, rgba(255,255,255,0.1) 45%, #0ea5e9)` }}
      >
        <div className="relative flex items-center gap-4 rounded-[26px] p-5" style={{ background: 'rgba(6,18,36,0.78)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
          <span className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full opacity-40 blur-3xl" style={{ background: C.teal }} />
          <span className="dfy-float flex h-16 w-16 shrink-0 items-center justify-center rounded-3xl shadow-xl" style={{ background: `linear-gradient(135deg, ${C.teal}, #0ea5e9)` }}>
            <Navigation className="h-8 w-8 text-white" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xl font-black leading-tight">Get my destination</p>
            <p className="mt-1 text-[12.5px] leading-snug" style={{ color: C.muted }}>Choose where you are and where to go — see the whole route on the map.</p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" style={{ color: C.teal }} />
        </div>
      </button>
      <div className="mt-3 grid grid-cols-2 gap-3">
        {options.map((o, i) => (
          <OptionCard key={o.title} option={o} index={i + 1} />
        ))}
      </div>
      <InstallAppCard />
      <p className="mt-auto pt-4 text-center text-[10px]" style={{ color: 'rgba(148,163,184,0.7)' }}>
        Powered by DestinofyAI · Destinofy AI Pvt Ltd
      </p>
    </main>
  );
}

interface Option {
  title: string;
  caption: string;
  icon: LucideIcon;
  to: string;
  hue: [string, string];
}

function OptionCard({ option: o, index }: { option: Option; index: number }) {
  const navigate = useNavigate();
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const Icon = o.icon;
  return (
    <button
      type="button"
      onClick={() => navigate(o.to)}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -10, y: ((e.clientX - r.left) / r.width - 0.5) * 10 });
      }}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      className="dfy-pop dfy-card group relative overflow-hidden rounded-3xl p-[1.5px] text-left"
      style={{
        animationDelay: `${0.12 + index * 0.11}s`,
        background: `linear-gradient(135deg, ${o.hue[0]}, rgba(255,255,255,0.08) 45%, ${o.hue[1]})`,
        transform: `perspective(700px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
      }}
    >
      <div className="relative flex h-full flex-col gap-3 rounded-[22px] p-4" style={{ background: 'rgba(6,18,36,0.72)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
        <span className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full opacity-40 blur-2xl" style={{ background: o.hue[0] }} />
        <div className="flex items-start justify-between">
          <span className="dfy-float flex h-11 w-11 items-center justify-center rounded-2xl shadow-lg" style={{ background: `linear-gradient(135deg, ${o.hue[0]}, ${o.hue[1]})`, animationDelay: `${index * 0.4}s` }}>
            <Icon className="h-5 w-5 text-white" />
          </span>
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" style={{ color: o.hue[0] }} />
        </div>
        <div>
          <p className="text-[15px] font-extrabold leading-snug">{o.title}</p>
          <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: C.muted }}>{o.caption}</p>
        </div>
      </div>
    </button>
  );
}

function StepHeader({ n, title, onBack }: { n: number; title: string; onBack: () => void }) {
  return (
    <div className="dfy-rise flex items-center gap-3">
      <button type="button" onClick={onBack} aria-label="Back" className="flex h-9 w-9 items-center justify-center rounded-full" style={{ background: 'rgba(6,18,36,0.75)', border: '1px solid rgba(148,163,184,0.25)' }}>
        <ArrowLeft className="h-4 w-4" />
      </button>
      <div style={{ textShadow: '0 1px 8px rgba(4,16,31,0.95)' }}>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: C.teal }}>Step {n} of 2</p>
        <h1 className="text-xl font-black leading-tight">{title}</h1>
      </div>
    </div>
  );
}

function PlaceList({ places, onPick, query }: { places: Place[]; onPick: (p: Place) => void; query: string }) {
  const q = query.trim().toLowerCase();
  const list = q ? places.filter((p) => p.name.toLowerCase().includes(q)) : places;
  if (!list.length) return <p className="px-1 text-sm" style={{ color: C.muted }}>No place matches “{query}”.</p>;
  return (
    <div className="flex flex-col gap-2">
      {list.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onPick(p)}
          className="flex items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors"
          style={{ background: 'rgba(6,18,36,0.78)', border: '1px solid rgba(148,163,184,0.2)', backdropFilter: 'blur(10px)' }}
        >
          <MapPinned className="h-4 w-4 shrink-0" style={{ color: C.orange }} />
          <span className="min-w-0 flex-1 truncate">{clean(p.name)}</span>
          <ChevronRight className="h-4 w-4" style={{ color: C.muted }} />
        </button>
      ))}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder, onSubmit }: { value: string; onChange: (v: string) => void; placeholder: string; onSubmit?: () => void }) {
  return (
    <form
      className="flex items-center gap-2 rounded-2xl p-1.5 pl-3"
      style={{ background: 'rgba(15,23,42,0.92)', border: '1px solid rgba(20,184,166,0.45)' }}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
    >
      <Search className="h-4 w-4 shrink-0" style={{ color: C.teal }} />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        enterKeyHint={onSubmit ? 'go' : 'search'}
        className="min-w-0 flex-1 bg-transparent py-2 text-sm font-medium outline-none placeholder:text-slate-400"
        style={{ color: C.text }}
      />
      {onSubmit && (
        <button type="submit" disabled={!value.trim()} className="flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold disabled:opacity-40" style={{ background: C.teal, color: '#04101f' }}>
          <Navigation className="h-3.5 w-3.5" /> Go
        </button>
      )}
    </form>
  );
}

/** Step 1 — where are you? Pick the place. */
function FromStep({ places, onBack, onPick }: { places: Place[]; onBack: () => void; onPick: (p: Place) => void }) {
  const [query, setQuery] = useState('');
  return (
    <main className="flex flex-1 flex-col gap-4 pb-6">
      <StepHeader n={1} title="Where are you now?" onBack={onBack} />
      <div className="dfy-rise flex flex-col gap-2" style={{ animationDelay: '0.05s' }}>
        <p className="px-1 text-xs font-bold uppercase tracking-[0.2em]" style={{ color: '#cbd5e1', textShadow: '0 1px 6px rgba(4,16,31,0.95)' }}>
          Choose your current position
        </p>
        <SearchBox value={query} onChange={setQuery} placeholder="Search a place…" />
        <PlaceList places={places} query={query} onPick={onPick} />
      </div>
    </main>
  );
}

/** Step 2 — where to? Type it, or pick it. */
function ToStep({ from, places, onChangeFrom, onGo }: { from: Place; places: Place[]; onChangeFrom: () => void; onGo: (to: string) => void }) {
  const [query, setQuery] = useState('');
  return (
    <main className="flex flex-1 flex-col gap-4 pb-6">
      <StepHeader n={2} title="Where do you want to go?" onBack={onChangeFrom} />
      <div className="dfy-pop flex items-center gap-3 rounded-2xl px-4 py-3" style={{ background: 'rgba(20,184,166,0.14)', border: '1px solid rgba(20,184,166,0.45)', backdropFilter: 'blur(10px)' }}>
        <LocateFixed className="h-5 w-5 shrink-0" style={{ color: C.teal }} />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: C.teal }}>You are here</p>
          <p className="truncate text-base font-extrabold">{clean(from.name)}</p>
        </div>
        <button type="button" onClick={onChangeFrom} className="text-xs font-bold underline" style={{ color: '#99f6e4' }}>Change</button>
      </div>
      <div className="dfy-rise flex flex-col gap-2" style={{ animationDelay: '0.1s' }}>
        <SearchBox value={query} onChange={setQuery} placeholder="Type your destination…" onSubmit={() => onGo(query)} />
        <p className="mt-1 px-1 text-xs font-bold uppercase tracking-[0.2em]" style={{ color: '#cbd5e1', textShadow: '0 1px 6px rgba(4,16,31,0.95)' }}>
          Or choose a destination
        </p>
        <PlaceList places={places} query={query} onPick={(p) => onGo(p.name)} />
      </div>
    </main>
  );
}

// ── inner pages ─────────────────────────────────────────────────────────────

function Panel({ title, icon: Icon, hue, children }: { title: string; icon: LucideIcon; hue: [string, string]; children: ReactNode }) {
  const { base } = useOutletContext<Ctx>();
  return (
    <main className="flex flex-1 flex-col gap-4">
      <Link to={base} className="dfy-rise flex w-fit items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold" style={{ color: C.text, background: 'rgba(6,18,36,0.7)', backdropFilter: 'blur(8px)' }}>
        <ArrowLeft className="h-3.5 w-3.5" /> Back to options
      </Link>
      <div className="dfy-pop rounded-3xl p-[1.5px]" style={{ background: `linear-gradient(135deg, ${hue[0]}, rgba(255,255,255,0.08) 50%, ${hue[1]})` }}>
        <div className="flex flex-col gap-4 rounded-[22px] p-5" style={{ background: 'rgba(6,18,36,0.78)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: `linear-gradient(135deg, ${hue[0]}, ${hue[1]})` }}>
              <Icon className="h-5 w-5 text-white" />
            </span>
            <h1 className="text-xl font-black leading-tight">{title}</h1>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}

export function EventStartupsPage() {
  const { qr } = useOutletContext<Ctx>();
  // The festival ground among the organisers' places ("… VSF", else a ground).
  const places = useDestinations(qr.venueId).data ?? [];
  const ground = places.find((p) => /\bvsf\b/i.test(p.name)) ?? places.find((p) => /ground/i.test(p.name));
  const groundName = ground?.name.replace(/\s+/g, ' ').replace(/\s*-\s*VSF$/i, '').trim();
  return (
    <Panel title="Startup details" icon={Store} hue={[C.orange, '#facc15']}>
      <p className="text-sm leading-relaxed" style={{ color: C.muted }}>
        The startup stalls are in the tents on the{' '}
        <strong style={{ color: C.text }}>{groundName ?? 'festival ground'}</strong> — you can see them in the 3D view
        behind this page.
      </p>
      <div className="rounded-2xl p-4 text-sm" style={{ background: 'rgba(249,115,22,0.1)', border: '1px dashed rgba(249,115,22,0.45)' }}>
        The list of startups and their stall numbers will appear here once the organisers publish it.
      </div>
      <Link
        to={`/n/${qr.venueId}?from=${qr.locationId}&qr=${qr.code}${ground ? `&to=${encodeURIComponent(ground.name)}` : ''}`}
        className="flex items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold"
        style={{ background: `linear-gradient(90deg, ${C.orange}, #facc15)`, color: '#1f1300' }}
      >
        <Navigation className="h-4 w-4" /> Take me to the stalls <ChevronRight className="h-4 w-4" />
      </Link>
    </Panel>
  );
}

/**
 * People's Choice award: every startup with its USP ("More about startup"
 * for the rest), the visitor picks 1 to 3 favourites and submits — once.
 */
export function EventAwardPage() {
  const { qr, base } = useOutletContext<Ctx>();
  const slug = qr.eventSlug ?? '';
  const qc = useQueryClient();
  const { session } = useOutletContext<Ctx>();
  const token = session.token;
  const list = useQuery({ queryKey: ['award', slug], queryFn: () => awardApi.startups(slug), enabled: Boolean(slug) });
  const mine = useQuery({ queryKey: ['award-me', slug, session.visitor.id], queryFn: () => awardApi.myVote(slug, token), enabled: Boolean(slug) });
  const picks = list.data?.picks ?? 3;
  const startups = list.data?.startups ?? [];

  const [chosen, setChosen] = useState<string[]>([]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');

  const submit = useMutation({
    mutationFn: () => awardApi.vote(slug, token, chosen),
    onSuccess: (r) => {
      qc.setQueryData(['award-me', slug, session.visitor.id], r);
      setConfirming(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onError: (err) => {
      const e = extractApiError(err);
      setError(e.message);
      if (e.status === 409) void mine.refetch();
    },
  });

  const toggle = (id: string) => {
    setError('');
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < picks ? [...c, id] : c));
  };
  const toggleMore = (id: string) =>
    setOpenIds((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allOpen = startups.length > 0 && openIds.size === startups.length;

  const hue: [string, string] = ['#eab308', C.orange];
  const nameOf = (id: string) => startups.find((st) => st.id === id)?.name ?? 'A startup';

  if (list.isLoading || mine.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: hue[0] }} />
      </div>
    );
  }

  // Already voted (this phone): show their 3, no second vote.
  if (mine.data?.voted) {
    return (
      <Panel title="People's choice startup award" icon={Award} hue={hue}>
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: 'rgba(34,197,94,0.15)' }}>
            <CheckCircle2 className="h-8 w-8" style={{ color: '#22c55e' }} />
          </span>
          <p className="text-lg font-black">Thank you for voting!</p>
          <p className="text-sm" style={{ color: C.muted }}>{(mine.data.startupIds?.length ?? 0) === 1 ? 'Your choice:' : 'Your choices:'}</p>
        </div>
        <ol className="flex flex-col gap-2">
          {(mine.data.startupIds ?? []).map((id, i) => (
            <li key={id} className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.35)' }}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-black" style={{ background: hue[0], color: '#1f1300' }}>{i + 1}</span>
              <span className="font-bold">{nameOf(id)}</span>
            </li>
          ))}
        </ol>
        <p className="text-center text-xs" style={{ color: C.muted }}>Each person can vote only once. Results are announced by the organisers.</p>
        <Link to={base} className="rounded-2xl py-3 text-center text-sm font-extrabold" style={{ background: `linear-gradient(90deg, ${hue[0]}, ${hue[1]})`, color: '#1f1300' }}>
          Back to the dashboard
        </Link>
      </Panel>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-3 pb-28">
      <Link to={base} className="dfy-rise flex w-fit items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold" style={{ color: C.text, background: 'rgba(6,18,36,0.7)', backdropFilter: 'blur(8px)' }}>
        <ArrowLeft className="h-3.5 w-3.5" /> Back to options
      </Link>
      <div className="dfy-rise" style={{ textShadow: '0 2px 10px rgba(4,16,31,0.95)' }}>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: hue[0] }}>People's choice startup award</p>
        <h1 className="text-2xl font-black leading-tight">Choose up to {picks} startups</h1>
        <p className="mt-1 text-sm" style={{ color: '#cbd5e1' }}>Tap “Choose” on 1, 2 or {picks} startups you like most (not more than {picks}), then submit. You can vote only once.</p>
      </div>
      <button type="button" onClick={() => setOpenIds(allOpen ? new Set() : new Set(startups.map((st) => st.id)))}
        className="dfy-rise flex w-fit items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
        style={{ background: 'rgba(6,18,36,0.75)', border: '1px solid rgba(234,179,8,0.4)', color: '#fde68a' }}>
        <Info className="h-3.5 w-3.5" /> {allOpen ? 'Hide details of all startups' : 'About all startups — show every detail'}
      </button>

      {startups.length === 0 && (
        <p className="rounded-2xl p-4 text-sm" style={{ background: 'rgba(6,18,36,0.8)', color: C.muted }}>The startups for the award will appear here soon.</p>
      )}

      {startups.map((st, i) => {
        const pickedAt = chosen.indexOf(st.id);
        const picked = pickedAt >= 0;
        const full = !picked && chosen.length >= picks;
        const more = openIds.has(st.id);
        return (
          <div key={st.id} className="dfy-pop rounded-3xl p-[1.5px]" style={{ animationDelay: `${0.05 + i * 0.04}s`, background: picked ? `linear-gradient(135deg, ${hue[0]}, ${hue[1]})` : 'rgba(148,163,184,0.22)' }}>
            <div className="flex flex-col gap-2.5 rounded-[22px] p-4" style={{ background: picked ? 'rgba(40,28,4,0.88)' : 'rgba(6,18,36,0.84)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
              <div className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-black" style={picked ? { background: hue[0], color: '#1f1300' } : { background: 'rgba(148,163,184,0.15)' }}>
                  {picked ? pickedAt + 1 : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-extrabold leading-snug">{st.name}</p>
                  {st.usp && <p className={`mt-1 text-[13px] leading-snug ${more ? '' : 'line-clamp-3'}`} style={{ color: '#cbd5e1' }}>{st.usp}</p>}
                </div>
              </div>
              {more && (
                <div className="grid gap-2 rounded-2xl p-3 text-[13px]" style={{ background: 'rgba(15,23,42,0.7)' }}>
                  <MoreRow label="Founder(s)">{st.founders}</MoreRow>
                  <MoreRow label="Stage">{st.stage}</MoreRow>
                  <MoreRow label="Department · Institute">{[st.department, st.institute].filter(Boolean).join(' · ')}</MoreRow>
                  <MoreRow label="Achievements">{st.achievements}</MoreRow>
                  <MoreRow label="Links"><LinkText text={st.links} /></MoreRow>
                </div>
              )}
              <div className="flex gap-2">
                <button type="button" onClick={() => toggleMore(st.id)} className="flex flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-bold" style={{ background: 'rgba(148,163,184,0.12)', color: '#e2e8f0' }}>
                  <Info className="h-3.5 w-3.5" /> {more ? 'Less' : 'More about startup'}
                </button>
                <button type="button" onClick={() => toggle(st.id)} disabled={full}
                  className="flex flex-1 items-center justify-center gap-1 rounded-xl py-2 text-xs font-extrabold disabled:opacity-35"
                  style={picked ? { background: hue[0], color: '#1f1300' } : { background: 'rgba(234,179,8,0.15)', color: '#fde68a', border: '1px solid rgba(234,179,8,0.45)' }}>
                  {picked ? <><CheckCircle2 className="h-3.5 w-3.5" /> Chosen</> : full ? <>Max {picks} chosen</> : <><Heart className="h-3.5 w-3.5" /> Choose</>}
                </button>
              </div>
            </div>
          </div>
        );
      })}

      {/* Sticky submit bar */}
      {startups.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 px-4 pb-4 pt-2" style={{ background: 'linear-gradient(transparent, rgba(4,16,31,0.95) 35%)' }}>
          <div className="mx-auto flex max-w-md items-center gap-3 rounded-2xl p-2 pl-4" style={{ background: 'rgba(6,18,36,0.95)', border: '1px solid rgba(234,179,8,0.45)' }}>
            <div className="flex flex-1 items-center gap-1.5">
              {Array.from({ length: picks }, (_, k) => (
                <span key={k} className="h-2.5 w-2.5 rounded-full" style={{ background: k < chosen.length ? hue[0] : 'rgba(148,163,184,0.3)' }} />
              ))}
              <span className="ml-1 text-xs font-bold">{chosen.length} of {picks} chosen</span>
            </div>
            <button type="button" disabled={chosen.length < 1 || chosen.length > picks} onClick={() => { setError(''); setConfirming(true); }}
              className="rounded-xl px-4 py-2.5 text-sm font-extrabold disabled:opacity-40"
              style={{ background: `linear-gradient(90deg, ${hue[0]}, ${hue[1]})`, color: '#1f1300' }}>
              Submit vote
            </button>
          </div>
        </div>
      )}

      {/* Confirm the 1–3 choices (one vote per visitor) */}
      {confirming && (
        <div className="fixed inset-0 z-30 flex items-end justify-center p-3 sm:items-center" style={{ background: 'rgba(2,6,14,0.7)' }} onClick={() => !submit.isPending && setConfirming(false)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              setError('');
              submit.mutate();
            }}
            className="w-full max-w-md rounded-3xl p-5"
            style={{ background: '#0a1628', border: '1px solid rgba(234,179,8,0.45)' }}
          >
            <p className="text-lg font-black">Submit your vote</p>
            <ol className="mt-3 flex flex-col gap-1.5">
              {chosen.map((id, k) => (
                <li key={id} className="flex items-center gap-2 text-sm font-bold">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black" style={{ background: hue[0], color: '#1f1300' }}>{k + 1}</span>
                  {nameOf(id)}
                </li>
              ))}
            </ol>
            <p className="mt-3 text-[11px]" style={{ color: C.muted }}>You can vote only once — after submitting, your choice can't be changed.</p>
            {error && <p className="mt-2 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirming(false)} disabled={submit.isPending} className="flex-1 rounded-xl py-3 text-sm font-bold" style={{ background: 'rgba(148,163,184,0.15)' }}>Change</button>
              <button type="submit" disabled={submit.isPending} className="flex flex-[2] items-center justify-center gap-1.5 rounded-xl py-3 text-sm font-extrabold disabled:opacity-60" style={{ background: `linear-gradient(90deg, ${hue[0]}, ${hue[1]})`, color: '#1f1300' }}>
                {submit.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Submit my vote
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

function MoreRow({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div>
      <p className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: '#fbbf24' }}>{label}</p>
      <div className="break-words" style={{ color: '#e2e8f0' }}>{children}</div>
    </div>
  );
}

/** Web addresses in the text become links. */
function LinkText({ text }: { text: string }) {
  if (!text) return null;
  const parts = text.split(/((?:https?:\/\/|www\.)[^\s|]+|\b[a-z0-9-]+\.(?:com|in|org|net|io|co)\b[^\s|]*)/gi);
  return (
    <>
      {parts.map((p, i) =>
        /^(https?:\/\/|www\.|[a-z0-9-]+\.(com|in|org|net|io|co))/i.test(p) ? (
          <a key={i} href={/^https?:/i.test(p) ? p : `https://${p}`} target="_blank" rel="noreferrer" className="underline underline-offset-2" style={{ color: '#5eead4' }}>{p}</a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/** About you: the signed-in visitor's details and their unique QR code. */
export function EventDetailsPage() {
  const { session, signOut, qr } = useOutletContext<Ctx>();
  const v = session.visitor;
  const [qrUrl, setQrUrl] = useState('');
  useEffect(() => {
    // The QR holds the visitor's unique ID (scanned at gates / stalls).
    void QRCode.toDataURL(v.code, { width: 520, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#04101f', light: '#ffffff' } }).then(setQrUrl);
  }, [v.code]);
  const download = () => {
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `${v.code}.png`;
    a.click();
  };
  return (
    <Panel title="About you" icon={UserRound} hue={['#3b82f6', C.teal]}>
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="rounded-3xl bg-white p-3 shadow-xl" style={{ boxShadow: '0 0 0 4px rgba(20,184,166,0.5), 0 18px 40px rgba(0,0,0,0.5)' }}>
          {qrUrl ? <img src={qrUrl} alt={`Your QR code ${v.code}`} className="h-52 w-52" /> : <div className="h-52 w-52" />}
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: C.teal }}>Your unique ID</p>
          <p className="font-mono text-xl font-black tracking-wider">{v.code}</p>
          <p className="mt-0.5 text-xs" style={{ color: C.muted }}>Show this QR at the festival when asked.</p>
        </div>
        <button type="button" onClick={download} disabled={!qrUrl} className="flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-extrabold disabled:opacity-50" style={{ background: `linear-gradient(90deg, #3b82f6, ${C.teal})`, color: '#fff' }}>
          <Download className="h-4 w-4" /> Download my QR
        </button>
      </div>
      <div className="grid gap-2 rounded-2xl p-4 text-sm" style={{ background: 'rgba(15,23,42,0.7)' }}>
        {([['Full name', v.name], ['Institute', v.institute], ['Mobile', v.phone], ['Email', v.email], ['Event', qr.venueName]] as const).filter(([, val]) => Boolean(val)).map(([k, val]) => (
          <div key={k} className="flex justify-between gap-3">
            <span style={{ color: C.muted }}>{k}</span>
            <span className="min-w-0 truncate text-right font-semibold">{val}</span>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3">
          <span style={{ color: C.muted }}>Status</span>
          {v.authProvider === 'parul' || v.authProvider === 'google' ? (
            <span className="flex items-center gap-1 text-xs font-bold" style={{ color: '#22c55e' }}>
              <CheckCircle2 className="h-3.5 w-3.5" /> {v.authProvider === 'parul' ? 'Parul University account' : 'Google account'}
            </span>
          ) : v.phoneVerified ? (
            <span className="flex items-center gap-1 text-xs font-bold" style={{ color: '#22c55e' }}><CheckCircle2 className="h-3.5 w-3.5" /> Mobile verified</span>
          ) : (
            <span className="text-xs font-bold" style={{ color: C.muted }}>Registered</span>
          )}
        </div>
      </div>
      <button type="button" onClick={signOut} className="flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-sm font-bold" style={{ background: 'rgba(148,163,184,0.12)', color: '#e2e8f0' }}>
        <LogOut className="h-4 w-4" /> Sign out
      </button>
    </Panel>
  );
}

type OnSignedIn = (s: { token: string; visitor: VisitorProfile }) => void;

/**
 * Sign in before the dashboard. With Google set up on the server (a client ID):
 * "Login with Parul mail ID" (only @paruluniversity.ac.in Google accounts) or
 * "Login with Google" (any account). Without it: the older mobile + email form.
 */
function VisitorSignIn({ slug, venueName, onSignedIn }: { slug: string; venueName: string; onSignedIn: OnSignedIn }) {
  const config = useQuery({ queryKey: ['visitor-config', slug], queryFn: () => visitorApi.config(slug), staleTime: 60_000 });
  if (config.isLoading) {
    return (
      <div className="relative z-10 flex min-h-[100dvh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" style={{ color: C.teal }} />
      </div>
    );
  }
  const clientId = config.data?.googleClientId;
  if (clientId) {
    return <GoogleSignIn slug={slug} venueName={venueName} clientId={clientId} parulDomain={config.data?.parulDomain || 'paruluniversity.ac.in'} onSignedIn={onSignedIn} />;
  }
  return <PhoneSignIn slug={slug} venueName={venueName} onSignedIn={onSignedIn} />;
}

// Google Identity Services: loaded once, only on the sign-in screen.
interface GoogleTokenClient { requestAccessToken: (o?: { prompt?: string }) => void }
interface GoogleTokenResponse { access_token?: string; error?: string; error_description?: string }
type GoogleOAuth2 = { initTokenClient: (cfg: Record<string, unknown>) => GoogleTokenClient };
/** Google's sign-in library once loaded (the global is shared with Google Maps). */
const gOAuth = (): GoogleOAuth2 | undefined =>
  (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2;
let gisLoading: Promise<void> | null = null;
function loadGoogle(): Promise<void> {
  if (gOAuth()) return Promise.resolve();
  gisLoading ??= new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      gisLoading = null;
      reject(new Error('Could not load Google sign-in. Check your connection and try again.'));
    };
    document.head.appendChild(el);
  });
  return gisLoading;
}

function GoogleSignIn({ slug, venueName, clientId, parulDomain, onSignedIn }: { slug: string; venueName: string; clientId: string; parulDomain: string; onSignedIn: OnSignedIn }) {
  const [busy, setBusy] = useState<'parul' | 'google' | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(Boolean(gOAuth()));
  useEffect(() => {
    loadGoogle().then(() => setReady(true), (e: Error) => setError(e.message));
  }, []);

  const start = (parul: boolean) => {
    setError('');
    const oauth = gOAuth();
    if (!oauth) {
      setError('Google sign-in is still loading. Please try again in a moment.');
      return;
    }
    setBusy(parul ? 'parul' : 'google');
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: 'openid email profile',
      // Parul: Google shows only accounts on the Parul domain (the server checks it too).
      ...(parul ? { hd: parulDomain } : {}),
      callback: async (r: GoogleTokenResponse) => {
        if (!r.access_token) {
          setBusy(null);
          setError(r.error === 'access_denied' ? 'Sign-in was cancelled.' : r.error_description || 'Google sign-in failed. Please try again.');
          return;
        }
        try {
          onSignedIn(await visitorApi.google(slug, { accessToken: r.access_token, parul }));
        } catch (err) {
          setError(extractApiError(err).message);
        } finally {
          setBusy(null);
        }
      },
      error_callback: () => {
        setBusy(null);
        setError('The Google window was closed or blocked. Please allow pop-ups and try again.');
      },
    });
    client.requestAccessToken({ prompt: 'select_account' });
  };

  const btn = 'flex w-full items-center justify-center gap-2.5 rounded-2xl py-3.5 text-sm font-extrabold disabled:opacity-60';
  return (
    <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center px-4 py-8">
      <div className="dfy-rise mb-5 flex items-center gap-3">
        <img src="/logo-sm.png" alt="" className="h-11 w-11 rounded-xl object-contain" />
        <div className="leading-tight" style={{ textShadow: '0 1px 8px rgba(4,16,31,0.95)' }}>
          <p className="text-lg font-black">Destinofy<span style={{ color: C.teal }}>AI</span></p>
          <p className="text-[11px] font-medium" style={{ color: C.muted }}>Destinofy AI Pvt Ltd</p>
        </div>
      </div>
      <div className="dfy-pop rounded-3xl p-[1.5px]" style={{ background: `linear-gradient(135deg, ${C.teal}, rgba(255,255,255,0.08) 50%, #0ea5e9)` }}>
        <div className="flex flex-col gap-3 rounded-[22px] p-5" style={{ background: 'rgba(6,18,36,0.88)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: C.orange }}>Vadodara Startup Festival</p>
          <div>
            <h1 className="text-2xl font-black leading-tight">Log in</h1>
            <p className="mt-1 text-sm" style={{ color: C.muted }}>Welcome to {venueName}. Choose how you want to log in.</p>
          </div>
          <button type="button" disabled={!ready || busy !== null} onClick={() => start(true)} className={btn}
            style={{ background: `linear-gradient(90deg, ${C.teal}, #0ea5e9)`, color: '#04101f' }}>
            {busy === 'parul' ? <Loader2 className="h-4 w-4 animate-spin" /> : <img src="/logo-sm.png" alt="" className="h-5 w-5 rounded object-contain" />}
            Login with Parul mail ID
          </button>
          <p className="-mt-1 text-center text-[11px]" style={{ color: C.muted }}>Only emails ending in <b style={{ color: C.text }}>@{parulDomain}</b></p>
          <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-widest" style={{ color: C.muted }}>
            <span className="h-px flex-1" style={{ background: 'rgba(148,163,184,0.25)' }} /> or <span className="h-px flex-1" style={{ background: 'rgba(148,163,184,0.25)' }} />
          </div>
          <button type="button" disabled={!ready || busy !== null} onClick={() => start(false)} className={btn}
            style={{ background: '#ffffff', color: '#1f2937' }}>
            {busy === 'google' ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleLogo />}
            Login with Google
          </button>
          <p className="-mt-1 text-center text-[11px]" style={{ color: C.muted }}>Any Google account</p>
          {error && <p className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
        </div>
      </div>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * Before Google sign-in is set up: full name, institute, mobile, email → a
 * 6-digit code by SMS to the mobile → enter it → signed in (kept on this phone).
 */
function PhoneSignIn({ slug, venueName, onSignedIn }: { slug: string; venueName: string; onSignedIn: OnSignedIn }) {
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [form, setForm] = useState({ name: '', institute: '', phone: '', email: '' });
  const [otp, setOtp] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);
  // With no SMS service set up, sign-in has no code step ("Continue").
  const config = useQuery({ queryKey: ['visitor-config', slug], queryFn: () => visitorApi.config(slug), staleTime: 60_000 });
  const usesOtp = config.data?.otp ?? true;
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await visitorApi.requestOtp(
        slug,
        mode === 'signup' ? { mode, ...form } : { mode, phone: form.phone, email: form.email },
      );
      if (r.signedIn && r.token && r.visitor) {
        onSignedIn({ token: r.token, visitor: r.visitor });
        return;
      }
      setSentTo(r.phone ?? '');
      setStep('code');
      setOtp('');
      setWait(30);
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setBusy(true);
    setError('');
    try {
      onSignedIn(await visitorApi.verify(slug, { phone: form.phone, otp }));
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full rounded-xl px-3.5 py-3 text-sm font-medium outline-none focus:ring-2 focus:ring-teal-400/60';
  const inputStyle = { background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(148,163,184,0.28)', color: C.text };
  return (
    <div className="relative z-10 mx-auto flex min-h-[100dvh] max-w-md flex-col justify-center px-4 py-8">
      <div className="dfy-rise mb-5 flex items-center gap-3">
        <img src="/logo-sm.png" alt="" className="h-11 w-11 rounded-xl object-contain" />
        <div className="leading-tight" style={{ textShadow: '0 1px 8px rgba(4,16,31,0.95)' }}>
          <p className="text-lg font-black">Destinofy<span style={{ color: C.teal }}>AI</span></p>
          <p className="text-[11px] font-medium" style={{ color: C.muted }}>Destinofy AI Pvt Ltd</p>
        </div>
      </div>
      <div className="dfy-pop rounded-3xl p-[1.5px]" style={{ background: `linear-gradient(135deg, ${C.teal}, rgba(255,255,255,0.08) 50%, #0ea5e9)` }}>
        <div className="rounded-[22px] p-5" style={{ background: 'rgba(6,18,36,0.88)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }}>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: C.orange }}>Vadodara Startup Festival</p>
          {step === 'details' ? (
            <form
              className="mt-1 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {/* Sign up (new visitor) / Log in (registered visitor) */}
              <div className="mt-2 grid grid-cols-2 gap-1 rounded-2xl p-1" style={{ background: 'rgba(15,23,42,0.85)', border: '1px solid rgba(148,163,184,0.2)' }}>
                {(['signup', 'login'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => { setMode(m); setError(''); }}
                    className="rounded-xl py-2 text-sm font-extrabold transition-colors"
                    style={mode === m ? { background: `linear-gradient(90deg, ${C.teal}, #0ea5e9)`, color: '#04101f' } : { color: C.muted }}
                  >
                    {m === 'signup' ? 'Sign up' : 'Log in'}
                  </button>
                ))}
              </div>
              <div>
                <h1 className="text-2xl font-black leading-tight">{mode === 'signup' ? 'Create your account' : 'Welcome back'}</h1>
                <p className="mt-1 text-sm" style={{ color: C.muted }}>
                  {mode === 'signup' ? `Welcome to ${venueName}. ` : 'Log in with the mobile number and email you signed up with. '}
                  {usesOtp ? "We'll send a code by SMS to your mobile to confirm it's you." : mode === 'signup' ? 'Enter your details to continue.' : ''}
                </p>
              </div>
              {mode === 'signup' && (
                <>
                  <input className={input} style={inputStyle} placeholder="Full name" autoComplete="name" required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                  <input className={input} style={inputStyle} placeholder="Institute / college / company" autoComplete="organization" required minLength={2} value={form.institute} onChange={(e) => setForm({ ...form, institute: e.target.value })} />
                </>
              )}
              <input className={input} style={inputStyle} placeholder="Mobile number" type="tel" inputMode="tel" autoComplete="tel" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <input className={input} style={inputStyle} placeholder="Email address" type="email" inputMode="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <p className="text-[11px] leading-snug" style={{ color: C.muted }}>
                {mode === 'signup' ? (
                  <>One mobile number and one email per person. Already registered?{' '}
                    <button type="button" className="font-bold underline" style={{ color: '#5eead4' }} onClick={() => { setMode('login'); setError(''); }}>Log in</button></>
                ) : (
                  <>New here?{' '}
                    <button type="button" className="font-bold underline" style={{ color: '#5eead4' }} onClick={() => { setMode('signup'); setError(''); }}>Sign up</button></>
                )}
              </p>
              {error && <p className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
              <button type="submit" disabled={busy} className="mt-1 flex items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-extrabold disabled:opacity-60" style={{ background: `linear-gradient(90deg, ${C.teal}, #0ea5e9)`, color: '#04101f' }}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : usesOtp ? <Smartphone className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}{' '}
                {usesOtp ? 'Send OTP to my mobile' : mode === 'signup' ? 'Sign up' : 'Log in'}
              </button>
            </form>
          ) : (
            <form
              className="mt-1 flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <div>
                <h1 className="text-2xl font-black leading-tight">Enter the code</h1>
                <p className="mt-1 text-sm" style={{ color: C.muted }}>We sent a 6-digit code by SMS to <b style={{ color: C.text }}>{sentTo}</b>.</p>
              </div>
              <input
                className={`${input} text-center font-mono text-2xl tracking-[0.5em]`}
                style={inputStyle}
                placeholder="••••••"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              {error && <p className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5' }}>{error}</p>}
              <button type="submit" disabled={busy || otp.length !== 6} className="flex items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-extrabold disabled:opacity-50" style={{ background: `linear-gradient(90deg, ${C.teal}, #0ea5e9)`, color: '#04101f' }}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Verify & continue
              </button>
              <div className="flex items-center justify-between text-xs font-semibold">
                <button type="button" onClick={() => { setStep('details'); setError(''); }} style={{ color: C.muted }}>Change details</button>
                <button type="button" disabled={wait > 0 || busy} onClick={() => void send()} className="disabled:opacity-50" style={{ color: '#5eead4' }}>
                  {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// ── theme ───────────────────────────────────────────────────────────────────

function Aurora() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
      <span className="dfy-aurora absolute -left-24 -top-24 h-80 w-80 rounded-full blur-3xl" style={{ background: 'rgba(20,184,166,0.35)' }} />
      <span className="dfy-aurora absolute -right-28 top-1/3 h-96 w-96 rounded-full blur-3xl" style={{ background: 'rgba(249,115,22,0.25)', animationDelay: '-6s' }} />
      <span className="dfy-aurora absolute -bottom-32 left-1/4 h-80 w-80 rounded-full blur-3xl" style={{ background: 'rgba(168,85,247,0.22)', animationDelay: '-12s' }} />
    </div>
  );
}

function ThemeStyles() {
  return (
    <style>{`
      @keyframes dfy-pop { 0% { opacity: 0; transform: translateY(26px) scale(0.92) perspective(700px) rotateX(18deg); } 70% { opacity: 1; transform: translateY(-3px) scale(1.01); } 100% { opacity: 1; transform: none; } }
      .dfy-pop { opacity: 0; animation: dfy-pop 0.7s cubic-bezier(.2,.9,.3,1.2) forwards; }
      .dfy-card { transition: transform .25s ease, box-shadow .25s ease; box-shadow: 0 18px 40px -18px rgba(0,0,0,.7); }
      .dfy-card:active { transform: scale(0.97) !important; }
      @keyframes dfy-rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
      .dfy-rise { opacity: 0; animation: dfy-rise .7s ease forwards; }
      @keyframes dfy-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
      .dfy-float { animation: dfy-float 3.2s ease-in-out infinite; }
      @keyframes dfy-spin { to { transform: rotate(360deg) } }
      .dfy-ring { background: conic-gradient(from 0deg, #14b8a6, #0ea5e9, #a855f7, #f97316, #14b8a6); animation: dfy-spin 2.4s linear infinite; box-shadow: 0 0 60px rgba(20,184,166,.45); }
      @keyframes dfy-logo { 0% { opacity: 0; transform: scale(.4) rotate(-20deg) } 60% { opacity: 1; transform: scale(1.08) } 100% { transform: scale(1) } }
      .dfy-logo { animation: dfy-logo .9s cubic-bezier(.2,.9,.3,1.3) both; filter: drop-shadow(0 0 18px rgba(20,184,166,.6)); }
      @keyframes dfy-load { from { width: 0 } to { width: 100% } }
      .dfy-load { animation: dfy-load ${SPLASH_MS - 700}ms ease-in-out .6s both; }
      @keyframes dfy-aurora { 0%,100% { transform: translate(0,0) scale(1) } 33% { transform: translate(40px,30px) scale(1.15) } 66% { transform: translate(-30px,20px) scale(.9) } }
      .dfy-aurora { animation: dfy-aurora 18s ease-in-out infinite; }
      @keyframes dfy-shine { from { background-position: 0% 50% } to { background-position: 200% 50% } }
      .dfy-shine { background: linear-gradient(90deg, #14b8a6, #f97316, #a855f7, #14b8a6); background-size: 200% auto; -webkit-background-clip: text; background-clip: text; color: transparent; animation: dfy-shine 5s linear infinite; }
      @keyframes dfy-blink { 50% { opacity: .3 } }
      .dfy-blink { animation: dfy-blink 1.2s ease-in-out infinite; }
      @media (prefers-reduced-motion: reduce) { .dfy-pop,.dfy-rise,.dfy-float,.dfy-ring,.dfy-aurora,.dfy-shine,.dfy-logo,.dfy-load { animation-duration: 1ms !important; animation-iteration-count: 1 !important; } }
    `}</style>
  );
}
