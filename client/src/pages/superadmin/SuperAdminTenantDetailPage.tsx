import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Clock, Search, ScrollText, ShieldCheck } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/admin/EmptyState';
import { SuperAdminHeader } from '@/components/superadmin/SuperAdminHeader';
import { useTenantAuditLogs, useTenantDetail } from '@/hooks/useSuperAdmin';
import { extractApiError } from '@/lib/api';
import type { AuditLogEntry } from '@/lib/api/superAdmin';
import {
  describeAction,
  isDestructiveAction,
} from '@/components/superadmin/activityFormatter';
import { cn } from '@/lib/utils';

function formatTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function SuperAdminTenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useTenantDetail(id);

  return (
    <div className="min-h-screen bg-background">
      <SuperAdminHeader />

      <main className="container py-8">
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 text-muted-foreground">
          <Link to="/destinofy-control">
            <ArrowLeft className="h-4 w-4" />
            All tenants
          </Link>
        </Button>

        {isLoading && <DetailSkeleton />}

        {isError && (
          <EmptyState
            icon={Building2}
            title="Couldn't load tenant"
            description={extractApiError(error).message}
            action={
              <Button variant="outline" onClick={() => void refetch()}>
                Try again
              </Button>
            }
          />
        )}

        {!isLoading && data && (
          <>
            <header className="flex flex-col gap-3 pb-6 md:flex-row md:items-end md:justify-between">
              <div className="min-w-0">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Tenant
                </span>
                <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">
                  {data.name}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={data.isActive ? 'success' : 'destructive'}>
                    {data.isActive ? 'Active' : 'Suspended'}
                  </Badge>
                  <span>·</span>
                  <span>{data.slug}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    Created {new Date(data.createdAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
            </header>

            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Venues" value={data.stats.venueCount} icon={Building2} />
              <Stat label="Floors" value={data.stats.floorCount} icon={ShieldCheck} />
              <Stat label="Locations" value={data.stats.locationCount} icon={ShieldCheck} />
              <Stat label="QR codes" value={data.stats.qrCount} icon={ShieldCheck} />
            </section>

            <section className="mt-6 grid gap-3 sm:grid-cols-2">
              <Stat
                label="Queries (7d)"
                value={data.stats.queryCount7d}
                icon={Search}
                hint={
                  data.stats.queryCount7d > 0
                    ? `${Math.round(data.stats.resolvedRate7d * 100)}% resolved`
                    : 'no traffic yet'
                }
              />
              <Stat
                label="Last activity"
                value={data.stats.lastActivityAt ? new Date(data.stats.lastActivityAt).toLocaleString() : 'Never'}
                icon={Clock}
              />
            </section>

            <div className="mt-8 grid gap-6 lg:grid-cols-2">
              <Panel title="Top queries (30 days)">
                {data.topQueries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No queries yet.</p>
                ) : (
                  <ul className="divide-y">
                    {data.topQueries.map((q) => (
                      <li
                        key={q.query}
                        className="flex items-center justify-between gap-2 py-2 text-sm"
                      >
                        <span className="truncate font-mono">{q.query || '∅'}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {q.resolvedCount}/{q.count} resolved
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel title="Recent queries">
                {data.recentQueries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No queries yet.</p>
                ) : (
                  <ul className="divide-y">
                    {data.recentQueries.map((q) => (
                      <li key={q.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm">{q.query}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {formatTime(q.createdAt)}
                          </p>
                        </div>
                        <Badge variant={q.resolved ? 'success' : 'outline'}>
                          {q.resolved ? q.resolution ?? 'resolved' : 'unresolved'}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>

            <div className="mt-6">
              <Panel title="Admin users">
                {data.users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No users yet.</p>
                ) : (
                  <ul className="divide-y">
                    {data.users.map((u) => (
                      <li
                        key={u.id}
                        className="flex flex-col gap-1 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{u.name}</p>
                          <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                        </div>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Badge variant="outline">{u.role}</Badge>
                          <span>last login {formatTime(u.lastLoginAt)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>

            <div className="mt-6">
              <ActivityLogs tenantId={id!} />
            </div>
          </>
        )}
      </main>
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
        <div className="mt-2 text-xl font-semibold tracking-tight">{value}</div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="p-5">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </h3>
        {children}
      </CardContent>
    </Card>
  );
}

// Activity log panel — every create/update/delete by this tenant's admins
// plus any super-admin action against the tenant. Filters by action substring.
function ActivityLogs({ tenantId }: { tenantId: string }) {
  const [filter, setFilter] = useState('');
  const { data: logs, isLoading, isError, error } = useTenantAuditLogs(tenantId, filter || undefined);

  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            <ScrollText className="h-4 w-4" /> Activity log
          </div>
          <Input
            type="search"
            placeholder="Filter by action e.g. delete"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-8 w-full max-w-xs text-xs"
          />
        </div>

        {isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded" />
            ))}
          </div>
        )}

        {isError && (
          <p className="text-sm text-destructive">
            Failed to load activity log: {extractApiError(error).message}
          </p>
        )}

        {!isLoading && logs && logs.length === 0 && (
          <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
        )}

        {!isLoading && logs && logs.length > 0 && (
          <ul className="divide-y">
            {logs.map((l) => (
              <LogRow key={l.id} log={l} />
            ))}
          </ul>
        )}

        {!isLoading && logs && logs.length >= 100 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Showing the most recent 100 entries. Use the filter to narrow further.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function LogRow({ log }: { log: AuditLogEntry }) {
  const desc = describeAction(log.action);
  const destructive = isDestructiveAction(log.action);
  const targetLabel =
    desc.showTarget && log.targetName
      ? log.targetName
      : desc.showTarget && log.target
        ? log.target.slice(-6)
        : null;

  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0 flex-1">
        <p className="leading-snug">
          <span className="font-semibold text-foreground">{log.actor.name}</span>
          {log.actor.kind === 'super_admin' && (
            <span className="ml-1.5 text-[10px] uppercase tracking-wider text-primary">
              super-admin
            </span>
          )}
          {log.actor.isDeleted && (
            <span className="ml-1.5 text-[10px] uppercase tracking-wider text-destructive">
              removed
            </span>
          )}{' '}
          <span className={cn(destructive ? 'text-destructive' : 'text-muted-foreground')}>
            {desc.verb}
          </span>
          {targetLabel && (
            <>
              {' '}
              <span className="font-medium text-foreground">{targetLabel}</span>
            </>
          )}
          {desc.suffix && <span className="text-muted-foreground"> {desc.suffix}</span>}
        </p>
      </div>
      <div className="shrink-0 text-left text-xs text-muted-foreground sm:text-right">
        {formatTime(log.createdAt)}
      </div>
    </li>
  );
}

function DetailSkeleton() {
  return (
    <>
      <div className="space-y-3 pb-6">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-4 w-96" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    </>
  );
}
