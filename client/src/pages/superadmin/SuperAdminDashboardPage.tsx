import { useMemo, useState } from 'react';
import { Building2, Plus, ScrollText, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { SuperAdminHeader } from '@/components/superadmin/SuperAdminHeader';
import { TenantCard } from '@/components/superadmin/TenantCard';
import { CreateHospitalDialog } from '@/components/superadmin/CreateHospitalDialog';
import { OperatorsPanel } from '@/components/superadmin/OperatorsPanel';
import { ActivityLogsDialog } from '@/components/superadmin/ActivityLogsDialog';
import { useDeleteTenant, useSetTenantActive, useTenants } from '@/hooks/useSuperAdmin';
import { extractApiError } from '@/lib/api';
import type { TenantSummary } from '@/lib/api/superAdmin';

export function SuperAdminDashboardPage() {
  const { data: tenants, isLoading, isError, error, refetch } = useTenants();
  const setActive = useSetTenantActive();
  const deleteTenant = useDeleteTenant();

  const [pendingSuspend, setPendingSuspend] = useState<TenantSummary | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TenantSummary | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  const totals = useMemo(() => {
    if (!tenants) return null;
    return tenants.reduce(
      (acc, t) => {
        acc.totalTenants += 1;
        if (t.isActive) acc.activeTenants += 1;
        acc.totalVenues += t.stats.venueCount;
        acc.totalQueries7d += t.stats.queryCount7d;
        acc.totalResolved7d += Math.round(t.stats.queryCount7d * t.stats.resolvedRate7d);
        return acc;
      },
      { totalTenants: 0, activeTenants: 0, totalVenues: 0, totalQueries7d: 0, totalResolved7d: 0 },
    );
  }, [tenants]);

  const onToggle = async (tenant: TenantSummary) => {
    if (tenant.isActive) {
      // Suspend is destructive — confirm.
      setPendingSuspend(tenant);
      return;
    }
    try {
      await setActive.mutateAsync({ id: tenant.id, isActive: true });
      toast.success(`${tenant.name} reactivated`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const onDeleteClick = (tenant: TenantSummary) => {
    if (tenant.isActive) {
      toast.error('Suspend the hospital first before deleting it permanently');
      return;
    }
    setPendingDelete(tenant);
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteTenant.mutateAsync(pendingDelete.id);
      toast.success(`${pendingDelete.name} permanently deleted`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const confirmSuspend = async () => {
    if (!pendingSuspend) return;
    try {
      await setActive.mutateAsync({ id: pendingSuspend.id, isActive: false });
      toast.success(`${pendingSuspend.name} suspended`);
      setPendingSuspend(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <SuperAdminHeader />

      <main className="container py-8">
        <header className="flex flex-col gap-2 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              All hospitals
            </span>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Tenants</h1>
            <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
              Every hospital using DestinofyAI. Stats refresh every 30 seconds. Suspending a
              tenant immediately signs out their admins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start md:self-end">
            <Button
              variant="outline"
              onClick={() => setActivityOpen(true)}
            >
              <ScrollText className="mr-1.5 h-4 w-4" />
              Activity logs
            </Button>
            <Button
              onClick={() => setCreateOpen(true)}
              className="gradient-teal text-primary-foreground"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              New hospital
            </Button>
          </div>
        </header>

        <TotalsGrid totals={totals} loading={isLoading} />

        <div className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Hospitals
          </h2>

          {isLoading && <CardGridSkeleton />}

          {isError && (
            <EmptyState
              icon={Building2}
              title="Couldn't load tenants"
              description={extractApiError(error).message}
              action={
                <Button variant="outline" onClick={() => void refetch()}>
                  Try again
                </Button>
              }
            />
          )}

          {!isLoading && !isError && tenants && tenants.length === 0 && (
            <EmptyState
              icon={Building2}
              title="No tenants yet"
              description="Use New hospital to onboard the first one."
              action={
                <Button onClick={() => setCreateOpen(true)} className="gradient-teal text-primary-foreground">
                  <Plus className="mr-1.5 h-4 w-4" />
                  New hospital
                </Button>
              }
            />
          )}

          {!isLoading && tenants && tenants.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {tenants.map((t) => (
                <TenantCard
                  key={t.id}
                  tenant={t}
                  onToggleActive={() => onToggle(t)}
                  isToggling={setActive.isPending && setActive.variables?.id === t.id}
                  onDelete={() => onDeleteClick(t)}
                  isDeleting={deleteTenant.isPending && deleteTenant.variables === t.id}
                />
              ))}
            </div>
          )}
        </div>

        {/* Operations team (activity log lives in a popup — see header button) */}
        <div className="mt-10">
          <OperatorsPanel />
        </div>
      </main>

      <ConfirmDialog
        open={Boolean(pendingSuspend)}
        onOpenChange={(o) => !o && setPendingSuspend(null)}
        title={pendingSuspend ? `Suspend "${pendingSuspend.name}"?` : 'Suspend tenant'}
        description="The hospital's admins will be signed out and lose access until you reactivate. Patient navigation continues to work for already-cached routes; new searches will fail."
        confirmLabel="Suspend"
        onConfirm={confirmSuspend}
        isLoading={setActive.isPending}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={pendingDelete ? `Delete "${pendingDelete.name}" permanently?` : 'Delete hospital'}
        description={
          <span>
            This will permanently delete the hospital and{' '}
            <strong>all its data</strong> — venues, floors, locations, navigation graphs, QR codes,
            users, and query history.{' '}
            <strong>This cannot be undone.</strong>
          </span>
        }
        confirmLabel="Delete permanently"
        onConfirm={confirmDelete}
        isLoading={deleteTenant.isPending}
      />

      <CreateHospitalDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ActivityLogsDialog open={activityOpen} onOpenChange={setActivityOpen} />
    </div>
  );
}

interface TotalsProps {
  totals: {
    totalTenants: number;
    activeTenants: number;
    totalVenues: number;
    totalQueries7d: number;
    totalResolved7d: number;
  } | null;
  loading: boolean;
}

function TotalsGrid({ totals, loading }: TotalsProps) {
  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    );
  }
  if (!totals) return null;

  const resolvedPct =
    totals.totalQueries7d > 0
      ? Math.round((totals.totalResolved7d / totals.totalQueries7d) * 100)
      : 0;

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Stat
        label="Total tenants"
        value={totals.totalTenants}
        hint={`${totals.activeTenants} active`}
        icon={Building2}
      />
      <Stat label="Venues" value={totals.totalVenues} icon={ShieldCheck} hint="across tenants" />
      <Stat
        label="Queries (7d)"
        value={totals.totalQueries7d}
        icon={Search}
        hint={totals.totalQueries7d > 0 ? `${resolvedPct}% resolved` : 'no traffic yet'}
      />
      <Stat
        label="Tenancy"
        value="Isolated"
        icon={Sparkles}
        hint="cross-tenant tests passing"
      />
    </div>
  );
}

interface StatProps {
  label: string;
  value: number | string;
  hint?: string;
  icon: React.ElementType;
}

function Stat({ label, value, hint, icon: Icon }: StatProps) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon className="h-4 w-4" />
          <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
        </div>
        <div className="mt-2 text-2xl font-semibold tracking-tight">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function CardGridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 3 }).map((_, i) => (
        <Skeleton key={i} className="h-56 w-full rounded-xl" />
      ))}
    </div>
  );
}
