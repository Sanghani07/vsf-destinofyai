import { useState } from 'react';
import { Crown, Plus, ShieldCheck, Trash2, UserCog } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { CreateSuperAdminDialog } from './CreateSuperAdminDialog';
import {
  useDeleteSuperAdmin,
  useSuperAdmins,
} from '@/hooks/useSuperAdmin';
import { isSuperAdmin, useAuthStore } from '@/stores/authStore';
import { extractApiError } from '@/lib/api';
import type { SuperAdminEntry } from '@/lib/api/superAdmin';

/**
 * Roster of all super-admins. Anyone signed in as super-admin can see
 * this list and add new operators; only the primary super-admin sees the
 * remove buttons next to non-primary entries.
 */
export function OperatorsPanel() {
  const user = useAuthStore((s) => s.user);
  const currentId = user?.id;
  const currentIsPrimary = isSuperAdmin(user) ? !!user.isPrimary : false;

  const { data: admins, isLoading, isError, error } = useSuperAdmins();
  const deleteOp = useDeleteSuperAdmin();

  const [createOpen, setCreateOpen] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<SuperAdminEntry | null>(null);

  const confirmRemove = async () => {
    if (!pendingRemove) return;
    try {
      await deleteOp.mutateAsync(pendingRemove.id);
      toast.success(`${pendingRemove.name} removed`);
      setPendingRemove(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            <UserCog className="h-4 w-4" /> Super-admins
          </div>
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            className="gradient-teal text-primary-foreground"
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add super-admin
          </Button>
        </div>

        {isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full rounded-lg" />
            ))}
          </div>
        )}

        {isError && (
          <p className="text-sm text-destructive">
            Failed to load operators: {extractApiError(error).message}
          </p>
        )}

        {!isLoading && admins && (
          <ul className="divide-y divide-border/70">
            {admins.map((a) => {
              const isSelf = a.id === currentId;
              const canRemove = currentIsPrimary && !a.isPrimary && !isSelf;
              return (
                <li
                  key={a.id}
                  className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span className="truncate">{a.name}</span>
                      {a.isPrimary && (
                        <Badge variant="primary" className="inline-flex items-center gap-1">
                          <Crown className="h-3 w-3" />
                          Primary
                        </Badge>
                      )}
                      {isSelf && <Badge variant="outline">You</Badge>}
                      {a.forcePasswordChange && (
                        <Badge variant="warning" className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" />
                          Pending first sign-in
                        </Badge>
                      )}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{a.email}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
                    <span>
                      {a.lastLoginAt
                        ? `last login ${new Date(a.lastLoginAt).toLocaleDateString()}`
                        : 'never signed in'}
                    </span>
                    {canRemove && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setPendingRemove(a)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" />
                        Remove
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {!isLoading && !currentIsPrimary && (
          <p className="mt-4 text-xs text-muted-foreground">
            Only the primary super-admin can remove other operators. Reach out to them if you
            need someone taken off.
          </p>
        )}
      </CardContent>

      <CreateSuperAdminDialog open={createOpen} onOpenChange={setCreateOpen} />

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        onOpenChange={(o) => !o && setPendingRemove(null)}
        title={pendingRemove ? `Remove ${pendingRemove.name}?` : 'Remove super-admin'}
        description="They'll lose access immediately and their session will be cut off on their next request. The audit trail of past actions stays intact."
        confirmLabel="Remove"
        onConfirm={confirmRemove}
        isLoading={deleteOp.isPending}
      />
    </Card>
  );
}
