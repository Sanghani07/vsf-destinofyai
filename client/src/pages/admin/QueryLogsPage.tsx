import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Search,
  ScrollText,
  XCircle,
  Clock,
  Users,
  TrendingUp,
  CalendarDays,
  Target,
} from 'lucide-react';
import type { QueryLogFilterInput, QueryLogListItem } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/admin/EmptyState';
import { PageHeader } from '@/components/admin/PageHeader';
import { useQueryLogs, useQueryLogStats } from '@/hooks/useQueryLogs';
import { extractApiError } from '@/lib/api';
import { cn } from '@/lib/utils';

type ResolvedFilter = QueryLogFilterInput['resolved'];

function relativeTime(iso: string): string {
  const d = new Date(iso);
  const m = Math.round((Date.now() - d.getTime()) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString();
}

const PAGE_SIZE = 50;

export function QueryLogsPage() {
  const [search, setSearch] = useState('');
  const [resolved, setResolved] = useState<ResolvedFilter>('all');
  const [page, setPage] = useState(1);

  const filters = useMemo<Partial<QueryLogFilterInput>>(
    () => ({
      page,
      pageSize: PAGE_SIZE,
      resolved,
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    [page, resolved, search],
  );

  const { data, isLoading, isError, error, refetch, isFetching } = useQueryLogs(filters);
  const { data: stats, isLoading: statsLoading } = useQueryLogStats();

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <>
      <PageHeader
        eyebrow="Analytics"
        title="Query logs"
        description="Every patient search — resolved or not. Use this to spot missing keywords or unreachable destinations."
      />

      {/* ── Stats dashboard ── */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={<TrendingUp className="h-4 w-4" />}
          label="Total queries"
          value={statsLoading ? null : stats?.total ?? 0}
          sub="all time"
        />
        <StatCard
          icon={<CalendarDays className="h-4 w-4" />}
          label="Today"
          value={statsLoading ? null : stats?.today ?? 0}
          sub={`${stats?.thisWeek ?? 0} this week`}
        />
        <StatCard
          icon={<Users className="h-4 w-4" />}
          label="Unique visitors"
          value={statsLoading ? null : stats?.uniqueVisitorsLast7Days ?? 0}
          sub="last 7 days"
        />
        <StatCard
          icon={<Target className="h-4 w-4" />}
          label="Resolution rate"
          value={statsLoading ? null : `${stats?.resolvedRate ?? 0}%`}
          sub="queries understood"
          highlight={(stats?.resolvedRate ?? 0) >= 80}
        />
      </div>

      {/* ── Top destinations ── */}
      {(stats?.topDestinations?.length ?? 0) > 0 && (
        <Card className="mb-6">
          <CardContent className="p-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Top destinations
            </p>
            <ol className="space-y-2">
              {stats!.topDestinations.map((d, i) => (
                <li key={d.name} className="flex items-center gap-3">
                  <span className="w-4 shrink-0 text-right text-xs font-bold text-muted-foreground">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">{d.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{d.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{
                          width: `${Math.round((d.count / (stats!.topDestinations[0]?.count || 1)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      <Card className="mb-4">
        <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search query text…"
              className="pl-9"
            />
          </div>
          <div className="flex gap-1 rounded-lg border bg-card p-1">
            {(['all', 'resolved', 'unresolved'] as const).map((opt) => (
              <button
                key={opt}
                onClick={() => {
                  setResolved(opt);
                  setPage(1);
                }}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors',
                  resolved === opt
                    ? 'bg-secondary text-foreground shadow-soft'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {isLoading && <TableSkeleton />}

      {isError && (
        <EmptyState
          icon={ScrollText}
          title="Couldn't load query logs"
          description={extractApiError(error).message}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && data && data.items.length === 0 && (
        <EmptyState
          icon={ScrollText}
          title={search || resolved !== 'all' ? 'No matches' : 'No queries yet'}
          description={
            search || resolved !== 'all'
              ? 'Try clearing the search or filter.'
              : 'Patient queries will appear here as soon as someone scans a QR and searches.'
          }
        />
      )}

      {!isLoading && data && data.items.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y">
              {data.items.map((q) => (
                <QueryRow key={q.id} q={q} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {data && data.total > 0 && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Showing {(page - 1) * PAGE_SIZE + 1}–
            {Math.min(page * PAGE_SIZE, data.total)} of {data.total}
            {isFetching && page === data.page ? ' · refreshing…' : ''}
          </span>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </Button>
            <span className="px-3">
              {page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function QueryRow({ q }: { q: QueryLogListItem }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {q.resolved ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0 text-destructive" />
          )}
          <span className="truncate text-sm font-medium">"{q.query}"</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {q.destinationName && (
            <>
              <span>→</span>
              <span className="truncate">{q.destinationName}</span>
            </>
          )}
          {q.resolution && q.resolved && (
            <Badge variant="outline" className="capitalize">
              {q.resolution.replace('_', ' ')}
            </Badge>
          )}
          {q.cached && <Badge variant="outline">cached</Badge>}
          {typeof q.distanceM === 'number' && <span>{Math.round(q.distanceM)} m</span>}
          <span className="uppercase tracking-wider">{q.source}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
        <Clock className="h-3.5 w-3.5" />
        {relativeTime(q.createdAt)}
      </div>
    </li>
  );
}

function StatCard({
  icon,
  label,
  value,
  sub,
  highlight = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | string | null;
  sub?: string;
  highlight?: boolean;
}) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-4">
        <div className={cn(
          'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
          highlight ? 'bg-success/10 text-success' : 'bg-secondary text-muted-foreground',
        )}>
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          {value === null ? (
            <Skeleton className="mt-1 h-6 w-16" />
          ) : (
            <p className="text-2xl font-bold leading-none tracking-tight">{value}</p>
          )}
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function TableSkeleton() {
  return (
    <Card>
      <CardContent className="divide-y p-0">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2 px-4 py-3">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
