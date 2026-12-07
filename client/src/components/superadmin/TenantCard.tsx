import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Clock,
  PauseCircle,
  PlayCircle,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import type { TenantSummary } from '@/lib/api/superAdmin';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  tenant: TenantSummary;
  onToggleActive: () => void;
  isToggling?: boolean;
  onDelete: () => void;
  isDeleting?: boolean;
}

function formatRelative(iso: string | null): string {
  if (!iso) return '—';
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

export function TenantCard({ tenant, onToggleActive, isToggling, onDelete, isDeleting }: Props) {
  const resolvedPct = Math.round(tenant.stats.resolvedRate7d * 100);

  return (
    <Card
      className={cn(
        'border-border/70 transition-all hover:border-primary/40 hover:shadow-elevate',
        !tenant.isActive && 'opacity-70',
      )}
    >
      <CardContent className="flex flex-col gap-4 p-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg gradient-teal text-primary-foreground">
                <Building2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-base font-semibold">{tenant.name}</p>
                <p className="truncate text-xs text-muted-foreground">{tenant.slug}</p>
              </div>
            </div>
          </div>
          <Badge variant={tenant.isActive ? 'success' : 'destructive'}>
            {tenant.isActive ? 'Active' : 'Suspended'}
          </Badge>
        </header>

        <div className="grid grid-cols-3 gap-2 text-center">
          <Stat label="Venues" value={tenant.stats.venueCount} icon={Building2} />
          <Stat label="QR codes" value={tenant.stats.qrCount} icon={ScanLine} />
          <Stat label="Queries (7d)" value={tenant.stats.queryCount7d} icon={Search} />
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Clock className="h-3.5 w-3.5" />
          Last activity {formatRelative(tenant.stats.lastActivityAt)}
          {tenant.stats.queryCount7d > 0 && (
            <>
              <span className="mx-1">·</span>
              <span>{resolvedPct}% resolved</span>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            variant="outline"
            size="sm"
            onClick={onToggleActive}
            disabled={isToggling}
            className={cn(
              tenant.isActive
                ? 'text-destructive hover:bg-destructive/10 hover:text-destructive'
                : 'text-success hover:bg-success/10 hover:text-success',
            )}
          >
            {tenant.isActive ? (
              <>
                <PauseCircle className="h-3.5 w-3.5" />
                Suspend
              </>
            ) : (
              <>
                <PlayCircle className="h-3.5 w-3.5" />
                Activate
              </>
            )}
          </Button>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              disabled={isDeleting}
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              title="Delete hospital permanently"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
            <Button asChild size="sm" variant="ghost">
              <Link to={`/destinofy-control/tenants/${tenant.id}`}>
                Detail
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface StatProps {
  label: string;
  value: number | string;
  icon: React.ElementType;
}

function Stat({ label, value, icon: Icon }: StatProps) {
  return (
    <div className="rounded-lg bg-secondary/50 p-2">
      <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-muted-foreground">
        <Icon className="h-3 w-3" />
        {label}
      </div>
      <div className="mt-1 text-lg font-semibold tracking-tight">{value}</div>
    </div>
  );
}
