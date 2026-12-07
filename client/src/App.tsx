import { lazy, Suspense } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';
import { LandingPage } from '@/pages/public/LandingPage';
import { RouteGuard } from '@/components/RouteGuard';

const TEST_ENTRY_QR = (import.meta.env.VITE_TEST_ENTRY_QR as string | undefined)?.trim() || '';
// Event entry QR: when set, the plain link opens that event's home page
// (/v/<qr>) — used by the hosted (Railway) build. Takes priority over TEST_ENTRY_QR.
const EVENT_ENTRY_QR = (import.meta.env.VITE_EVENT_ENTRY_QR as string | undefined)?.trim() || '';

const ScanPage = lazy(() =>
  import('@/pages/public/ScanPage').then((m) => ({ default: m.ScanPage })),
);
const NavigatePage = lazy(() =>
  import('@/pages/public/NavigatePage').then((m) => ({ default: m.NavigatePage })),
);
// Code-split admin and super-admin trees so the public landing page only
// downloads what it needs. The fallback intentionally renders nothing — the
// main bundle is small enough that the gap is imperceptible on broadband.
const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/pages/admin/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ForceChangePasswordPage = lazy(() =>
  import('@/pages/admin/ForceChangePasswordPage').then((m) => ({
    default: m.ForceChangePasswordPage,
  })),
);
const AdminLayout = lazy(() =>
  import('@/pages/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })),
);
const AdminDashboardPage = lazy(() =>
  import('@/pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const VenuesPage = lazy(() =>
  import('@/pages/admin/VenuesPage').then((m) => ({ default: m.VenuesPage })),
);
const VenueDetailPage = lazy(() =>
  import('@/pages/admin/VenueDetailPage').then((m) => ({ default: m.VenueDetailPage })),
);
const GraphEditorPage = lazy(() =>
  import('@/pages/admin/GraphEditorPage').then((m) => ({ default: m.GraphEditorPage })),
);
const MappingsPage = lazy(() =>
  import('@/pages/admin/MappingsPage').then((m) => ({ default: m.MappingsPage })),
);
const LocationPhotosPage = lazy(() =>
  import('@/pages/admin/LocationPhotosPage').then((m) => ({ default: m.LocationPhotosPage })),
);
const HospitalUsersPage = lazy(() =>
  import('@/pages/admin/HospitalUsersPage').then((m) => ({ default: m.HospitalUsersPage })),
);
const QueryLogsPage = lazy(() =>
  import('@/pages/admin/QueryLogsPage').then((m) => ({ default: m.QueryLogsPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const PublicChoiceAwardPage = lazy(() =>
  import('@/pages/admin/PublicChoiceAwardPage').then((m) => ({ default: m.PublicChoiceAwardPage })),
);
const EventPhotographyPage = lazy(() =>
  import('@/pages/admin/EventPhotographyPage').then((m) => ({ default: m.EventPhotographyPage })),
);
const ev = () => import('@/pages/public/event/EventVisitor');
const EventVisitorLayout = lazy(() => ev().then((m) => ({ default: m.EventVisitorLayout })));
const EventHomePage = lazy(() => ev().then((m) => ({ default: m.EventHomePage })));
const EventStartupsPage = lazy(() => ev().then((m) => ({ default: m.EventStartupsPage })));
const EventAwardPage = lazy(() => ev().then((m) => ({ default: m.EventAwardPage })));
const EventDetailsPage = lazy(() => ev().then((m) => ({ default: m.EventDetailsPage })));
const FindMyPhotosPage = lazy(() =>
  import('@/pages/public/FindMyPhotosPage').then((m) => ({ default: m.FindMyPhotosPage })),
);
const EventSectionPage = lazy(() =>
  import('@/pages/admin/EventSectionPage').then((m) => ({ default: m.EventSectionPage })),
);
const SuperAdminDashboardPage = lazy(() =>
  import('@/pages/superadmin/SuperAdminDashboardPage').then((m) => ({
    default: m.SuperAdminDashboardPage,
  })),
);
const SuperAdminTenantDetailPage = lazy(() =>
  import('@/pages/superadmin/SuperAdminTenantDetailPage').then((m) => ({
    default: m.SuperAdminTenantDetailPage,
  })),
);

export function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        {/* Public */}
        {/* Testing: VITE_TEST_ENTRY_QR opens the patient map straight away
            (as if that QR was scanned); the landing page moves to /home. */}
        <Route
          path="/"
          element={
            EVENT_ENTRY_QR ? (
              <Navigate to={`/v/${EVENT_ENTRY_QR}`} replace />
            ) : TEST_ENTRY_QR ? (
              <Navigate to={`/s/${TEST_ENTRY_QR}`} replace />
            ) : (
              <LandingPage />
            )
          }
        />
        <Route path="/home" element={<LandingPage />} />

        {/* Patient flow — no auth, no admin chrome */}
        <Route path="/s/:code" element={<ScanPage />} />
        <Route path="/n/:venueId" element={<NavigatePage />} />

        {/* Event visitors — selfie search over the event's photos, no auth */}
        <Route path="/e/:slug/photos" element={<FindMyPhotosPage />} />

        {/* Festival visitors — splash, then the event home over the 3D campus */}
        <Route path="/v/:code" element={<EventVisitorLayout />}>
          <Route index element={<EventHomePage />} />
          <Route path="startups" element={<EventStartupsPage />} />
          <Route path="award" element={<EventAwardPage />} />
          <Route path="me" element={<EventDetailsPage />} />
        </Route>

        {/* Unified sign-in — both hospital admins and super-admins use this. */}
        <Route path="/login" element={<LoginPage />} />
        {/* Back-compat redirects for the old role-specific URLs. */}
        <Route path="/admin/login" element={<Navigate to="/login" replace />} />
        <Route path="/destinofy-control/login" element={<Navigate to="/login" replace />} />
        <Route path="/admin/register" element={<Navigate to="/login" replace />} />
        <Route path="/admin/forgot-password" element={<ForgotPasswordPage />} />
        <Route
          path="/admin/force-change-password"
          element={
            <RouteGuard role="admin">
              <ForceChangePasswordPage />
            </RouteGuard>
          }
        />

        {/* Admin protected — nested routes share the AdminLayout shell */}
        <Route
          path="/admin"
          element={
            <RouteGuard role="admin">
              <AdminLayout />
            </RouteGuard>
          }
        >
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminDashboardPage />} />
          <Route path="venues" element={<VenuesPage />} />
          <Route path="venues/:id" element={<VenueDetailPage />} />
          <Route path="venues/:id/graph" element={<GraphEditorPage />} />
          <Route path="venues/:id/mappings" element={<MappingsPage />} />
          <Route path="venues/:id/photos" element={<LocationPhotosPage />} />
          <Route path="users" element={<HospitalUsersPage />} />
          <Route path="query-logs" element={<QueryLogsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="event/photography" element={<EventPhotographyPage />} />
          <Route path="event/public-choice-award" element={<PublicChoiceAwardPage />} />
          <Route path="event/:section" element={<EventSectionPage />} />
        </Route>

        {/* Super admin — same /login for sign-in, hidden routes from there. */}
        <Route
          path="/destinofy-control/force-change-password"
          element={
            <RouteGuard role="super_admin" redirect="/login">
              <ForceChangePasswordPage />
            </RouteGuard>
          }
        />
        <Route
          path="/destinofy-control"
          element={
            <RouteGuard role="super_admin" redirect="/login">
              <SuperAdminDashboardPage />
            </RouteGuard>
          }
        />
        <Route
          path="/destinofy-control/tenants/:id"
          element={
            <RouteGuard role="super_admin" redirect="/login">
              <SuperAdminTenantDetailPage />
            </RouteGuard>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
