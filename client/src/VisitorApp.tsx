import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ScanLine } from 'lucide-react';

// The visitor website: only what someone who scanned a QR uses. No login,
// no admin pages — those live on the admin website.
//   /s/:code         scan landing (→ event home for festival QRs)
//   /v/:code/*       event home: destination, photos, startups, award, details
//   /n/:venueId      route finder + maps
//   /e/:slug/photos  find my event photos

/** QR used when the visitor site is opened without scanning (the main entrance). */
const ENTRY_QR = (import.meta.env.VITE_ENTRY_QR as string | undefined)?.trim();

const ScanPage = lazy(() => import('@/pages/public/ScanPage').then((m) => ({ default: m.ScanPage })));
const NavigatePage = lazy(() => import('@/pages/public/NavigatePage').then((m) => ({ default: m.NavigatePage })));
const FindMyPhotosPage = lazy(() => import('@/pages/public/FindMyPhotosPage').then((m) => ({ default: m.FindMyPhotosPage })));
const ev = () => import('@/pages/public/event/EventVisitor');
const EventVisitorLayout = lazy(() => ev().then((m) => ({ default: m.EventVisitorLayout })));
const EventHomePage = lazy(() => ev().then((m) => ({ default: m.EventHomePage })));
const EventStartupsPage = lazy(() => ev().then((m) => ({ default: m.EventStartupsPage })));
const EventAwardPage = lazy(() => ev().then((m) => ({ default: m.EventAwardPage })));
const EventDetailsPage = lazy(() => ev().then((m) => ({ default: m.EventDetailsPage })));

export function VisitorApp() {
  return (
    <Suspense fallback={null}>
      <Routes>
        {/* The plain link opens the dashboard straight away, from the entry QR. */}
        <Route path="/" element={ENTRY_QR ? <Navigate to={`/v/${ENTRY_QR}`} replace /> : <ScanFirst />} />
        <Route path="/s/:code" element={<ScanPage />} />
        <Route path="/n/:venueId" element={<NavigatePage />} />
        <Route path="/e/:slug/photos" element={<FindMyPhotosPage />} />
        <Route path="/v/:code" element={<EventVisitorLayout />}>
          <Route index element={<EventHomePage />} />
          <Route path="startups" element={<EventStartupsPage />} />
          <Route path="award" element={<EventAwardPage />} />
          <Route path="me" element={<EventDetailsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

/** Opened without a QR: ask the visitor to scan one. */
function ScanFirst() {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-5 px-6 text-center" style={{ background: '#04101f', color: '#f1f5f9' }}>
      <img src="/logo.png" alt="DestinofyAI" className="h-24 w-24 object-contain" style={{ filter: 'drop-shadow(0 0 18px rgba(20,184,166,.55))' }} />
      <div>
        <p className="text-3xl font-black tracking-tight">
          Destinofy<span style={{ color: '#14b8a6' }}>AI</span>
        </p>
        <p className="mt-1 text-xs font-semibold uppercase tracking-[0.3em]" style={{ color: '#94a3b8' }}>Destinofy AI Pvt Ltd</p>
      </div>
      <div className="flex max-w-xs items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm" style={{ background: 'rgba(20,184,166,0.1)', border: '1px solid rgba(20,184,166,0.35)' }}>
        <ScanLine className="h-6 w-6 shrink-0" style={{ color: '#14b8a6' }} />
        Scan a DestinofyAI QR code at the event to begin.
      </div>
    </div>
  );
}
