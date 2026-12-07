import { useState } from 'react';
import { Crown } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { useSuperAdminActivity } from '@/hooks/useSuperAdmin';
import { extractApiError } from '@/lib/api';
import type { SuperAdminActivityEntry } from '@/lib/api/superAdmin';
import { describeAction, isDestructiveAction } from './activityFormatter';
import { cn } from '@/lib/utils';

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Global super-admin activity feed — every action by any super-admin
 * across the platform. Lives in a popup so it doesn't stretch the
 * dashboard layout as logs accumulate.
 */
export function ActivityLogsDialog({ open, onOpenChange }: Props) {
  const [filter, setFilter] = useState('');
  // Skip the query while the dialog is closed — no point fetching logs
  // the user can't see.
  const { data: logs, isLoading, isError, error } = useSuperAdminActivity(
    filter || undefined,
    open,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] w-full max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Super-admin activity</DialogTitle>
          <DialogDescription>
            Every action by any super-admin across the platform. Filter by action name to
            narrow the list (e.g. <code className="rounded bg-secondary px-1 text-xs">tenant</code>{' '}
            for hospital changes).
          </DialogDescription>
        </DialogHeader>

        <Input
          type="search"
          placeholder="Filter by action e.g. tenant, suspend, superAdmin.create"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="my-2"
        />

        <div className="flex-1 overflow-y-auto pr-1">
          {isLoading && (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded" />
              ))}
            </div>
          )}

          {isError && (
            <p className="text-sm text-destructive">
              Failed to load activity: {extractApiError(error).message}
            </p>
          )}

          {!isLoading && logs && logs.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No super-admin activity yet.
            </p>
          )}

          {!isLoading && logs && logs.length > 0 && (
            <ul className="divide-y divide-border/70">
              {logs.map((l) => (
                <Row key={l.id} log={l} />
              ))}
            </ul>
          )}

          {!isLoading && logs && logs.length >= 100 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Showing the most recent 100 entries. Use the filter to narrow further.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({ log }: { log: SuperAdminActivityEntry }) {
  const desc = describeAction(log.action);
  const destructive = isDestructiveAction(log.action);
  const targetLabel =
    desc.showTarget && log.targetName
      ? log.targetName
      : desc.showTarget && log.target
        ? `${log.target.slice(-6)}` // tail of the id as a fallback when name didn't resolve
        : null;

  return (
    <li className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-start sm:justify-between sm:gap-3">
      <div className="min-w-0 flex-1">
        {/* Sentence: <actor> <verb> <target> <suffix?> */}
        <p className="leading-snug">
          <span className="font-semibold text-foreground">{log.actor.name}</span>
          {log.actor.isPrimary && (
            <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-primary">
              <Crown className="h-3 w-3" />
              primary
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
