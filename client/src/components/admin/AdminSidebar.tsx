import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Building2,
  Users,
  ScrollText,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { BrandMark } from '@/components/public/BrandMark';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { eventOptions, isEventTenant } from '@/lib/eventWorkspace';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

// Lean sidebar — only items that lead to a real, working page.
// Floor plans / floors / locations / paths / mappings / QR codes are all
// venue-scoped features reached via Venues → venue detail → relevant tab.
const items: NavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/venues', label: 'Venues', icon: Building2 },
  { to: '/admin/users', label: 'Hospital users', icon: Users },
  { to: '/admin/query-logs', label: 'Query logs', icon: ScrollText },
  { to: '/admin/settings', label: 'Settings', icon: Settings },
];

// Event organisations: the dashboard plus their event options, nothing else.
const eventItems: NavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
  ...eventOptions.map((o) => ({ to: o.href, label: o.title, icon: o.icon })),
];

export function AdminSidebar({ tenantName }: { tenantName: string | undefined }) {
  const isEvent = isEventTenant(useAuthStore((s) => s.tenant));
  const navItems = isEvent ? eventItems : items;
  return (
    <aside
      className="hidden h-screen w-60 shrink-0 flex-col border-r bg-card lg:flex"
      aria-label="Admin navigation"
    >
      <div className="flex h-16 items-center border-b px-5">
        <BrandMark />
      </div>

      <div className="px-5 py-4">
        <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {isEvent ? 'Event' : 'Hospital'}
        </div>
        <div className="mt-1 truncate text-sm font-semibold" title={tenantName}>
          {tenantName ?? '—'}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        <ul className="flex flex-col gap-0.5">
          {navItems.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon
                      className={cn(
                        'h-4 w-4 shrink-0 transition-colors',
                        isActive ? 'text-primary' : 'text-muted-foreground',
                      )}
                    />
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
