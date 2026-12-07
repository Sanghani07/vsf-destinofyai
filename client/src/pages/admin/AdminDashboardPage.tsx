import { Link } from 'react-router-dom';
import {
  Building2,
  Map,
  Wand2,
  ShieldCheck,
  Users,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/admin/PageHeader';
import { useAuthStore } from '@/stores/authStore';
import { adminApi, type AdminStats } from '@/lib/api/admin';
import { eventOptions, isEventTenant } from '@/lib/eventWorkspace';

interface StatCard {
  label: string;
  value: string;
  hint: string;
  icon: LucideIcon;
}

function buildStats(data: AdminStats | undefined, loading: boolean): StatCard[] {
  const v = loading ? '…' : String(data?.venueCount ?? '—');
  const f = loading ? '…' : String(data?.floorCount ?? '—');
  const p = loading ? '…' : String(data?.planCount ?? '—');

  return [
    {
      label: 'Venues',
      value: v,
      hint: !data || data.venueCount === 0
        ? 'No buildings added yet'
        : data.venueCount === 1 ? '1 active building' : `${data.venueCount} active buildings`,
      icon: Building2,
    },
    {
      label: 'Floors',
      value: f,
      hint: !data || data.floorCount === 0
        ? 'Add floors inside a venue'
        : data.floorCount === 1 ? '1 floor across all venues' : `${data.floorCount} floors across all venues`,
      icon: Map,
    },
    {
      label: 'Floor plans',
      value: p,
      hint: !data || data.planCount === 0
        ? 'Upload a plan to map a floor'
        : data.planCount === 1 ? '1 uploaded plan' : `${data.planCount} uploaded plans`,
      icon: Wand2,
    },
    {
      label: 'Your data',
      value: 'Private',
      hint: 'Visible only to your team',
      icon: ShieldCheck,
    },
  ];
}

export function AdminDashboardPage() {
  const tenant = useAuthStore((s) => s.tenant);
  return isEventTenant(tenant) ? <EventDashboard /> : <HospitalDashboard />;
}

// Event organisations see only their event options — no hospital stats.
function EventDashboard() {
  const user = useAuthStore((s) => s.user);
  const tenant = useAuthStore((s) => s.tenant);
  const firstName = user && 'name' in user ? user.name.split(' ')[0] : '';

  return (
    <>
      <PageHeader
        eyebrow="Dashboard"
        title={firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        description={`Plan and run ${tenant?.name ?? 'your event'} from here.`}
      />

      <div className="grid gap-4 md:grid-cols-2">
        {eventOptions.map((o, i) => (
          <Link
            key={o.key}
            to={o.href}
            className="group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="h-full border-border/70 transition-all group-hover:border-primary/40 group-hover:shadow-elevate">
              <CardHeader className="flex flex-row items-start gap-3 space-y-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
                  <o.icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <CardTitle className="text-base">
                    {i + 1}. {o.title}
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">{o.body}</p>
                </div>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}

function HospitalDashboard() {
  const user = useAuthStore((s) => s.user);
  const firstName = user && 'name' in user ? user.name.split(' ')[0] : '';

  const { data: statsData, isLoading: statsLoading } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: adminApi.stats,
  });

  const stats = buildStats(statsData, statsLoading);

  return (
    <>
      <PageHeader
        eyebrow="Dashboard"
        title={firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        description="Set up your hospital so patients can find their way — add your buildings, map each floor, and review the results."
        actions={
          <Button asChild className="gradient-teal text-primary-foreground">
            <Link to="/admin/venues">
              <Building2 className="mr-1 h-4 w-4" />
              Manage venues
            </Link>
          </Button>
        }
      />

      {/* Quick stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} className="border-border/70">
            <CardContent className="p-5">
              <div className="flex items-center gap-2.5 text-muted-foreground">
                <s.icon className="h-4 w-4" />
                <span className="text-xs font-medium uppercase tracking-wider">{s.label}</span>
              </div>
              <div className="mt-3 text-2xl font-semibold tracking-tight">{s.value}</div>
              <div className="mt-1 text-xs text-muted-foreground">{s.hint}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Feature overview */}
      <section className="mt-10">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Platform overview
        </h2>

        <div className="grid gap-4 md:grid-cols-2">
          {features.map((f) => (
            <Card key={f.title} className="group border-border/70 transition-all hover:border-primary/40 hover:shadow-elevate">
              <CardHeader className="flex flex-row items-start gap-3 space-y-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
                  <f.icon className="h-4 w-4" />
                </span>
                <div className="flex-1 min-w-0">
                  <CardTitle className="text-base">{f.title}</CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="-ml-2 text-primary hover:text-primary"
                >
                  <Link to={f.href}>
                    {f.cta}
                    <ArrowRight className="ml-1 h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}

const features = [
  {
    icon: Building2,
    title: 'Venue & floor management',
    body: 'Add your hospital buildings, create floors within them, and keep everything organised in one place. Each floor holds its own plans and settings.',
    href: '/admin/venues',
    cta: 'Manage venues',
  },
  {
    icon: Users,
    title: 'Hospital user management',
    body: 'Invite and manage your hospital staff who need admin access. Control who can edit venues, upload floor plans, and view patient query logs.',
    href: '/admin/users',
    cta: 'Manage hospital users',
  },
  {
    icon: Map,
    title: 'Turn-by-turn patient navigation',
    body: 'Patients scan a QR code at any entrance, type or speak their destination, and receive a visual step-by-step route on the floor plan. Multi-floor journeys are handled automatically.',
    href: '/admin/query-logs',
    cta: 'View navigation logs',
  },
  {
    icon: ShieldCheck,
    title: 'Secure, isolated hospital data',
    body: 'Your venues, maps and patient queries are completely isolated from every other organisation on the platform. Every admin action is recorded in a tamper-proof audit log.',
    href: '/admin/settings',
    cta: 'Open settings',
  },
] as const;
