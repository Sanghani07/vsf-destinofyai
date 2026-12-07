import { Outlet } from 'react-router-dom';
import { AdminSidebar } from '@/components/admin/AdminSidebar';
import { UserMenu } from '@/components/admin/UserMenu';
import { useAuthStore } from '@/stores/authStore';

/**
 * Persistent shell for /admin/* — sidebar (desktop) + topbar + outlet.
 * Mobile collapses the sidebar; we'll add a slide-out drawer in a later
 * pass once we have a real-world admin testing on a phone.
 */
export function AdminLayout() {
  const tenant = useAuthStore((s) => s.tenant);

  return (
    <div className="flex min-h-screen bg-secondary/30">
      <AdminSidebar tenantName={tenant?.name} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b bg-background/80 px-4 backdrop-blur md:px-6 lg:px-8">
          <div className="lg:hidden">
            <span className="text-sm font-semibold">{tenant?.name ?? 'DestinofyAI'}</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <UserMenu />
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-6xl animate-fade-in">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
