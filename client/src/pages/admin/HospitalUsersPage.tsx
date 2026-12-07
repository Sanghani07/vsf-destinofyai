import { useState } from 'react';
import { Pencil, Plus, Trash2, UserCog, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { PageHeader } from '@/components/admin/PageHeader';
import { UserDialog } from '@/components/admin/users/UserDialog';
import { useDeleteUser, useUsers } from '@/hooks/useUsers';
import { useAuthStore } from '@/stores/authStore';
import { extractApiError } from '@/lib/api';
import type { HospitalUser } from '@/lib/api/users';

function formatRelative(iso: string | undefined): string {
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

export function HospitalUsersPage() {
  const { data: users, isLoading, isError, error, refetch } = useUsers();
  const me = useAuthStore((s) => s.user);
  const myId = me && 'id' in me ? me.id : undefined;
  const deleteMutation = useDeleteUser();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<HospitalUser | null>(null);
  const [pendingDelete, setPendingDelete] = useState<HospitalUser | null>(null);

  const onCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const onEdit = (u: HospitalUser) => {
    setEditing(u);
    setDialogOpen(true);
  };

  const onConfirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deleteMutation.mutateAsync(pendingDelete.id);
      toast.success(`${pendingDelete.name} removed`);
      setPendingDelete(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Access control"
        title="Hospital users"
        description="Invite staff and manage who can sign in to your hospital's admin panel."
        actions={
          <Button onClick={onCreate} className="gradient-teal text-primary-foreground">
            <Plus className="h-4 w-4" />
            New user
          </Button>
        }
      />

      {isLoading && <ListSkeleton />}

      {isError && (
        <EmptyState
          icon={Users}
          title="Couldn't load users"
          description={extractApiError(error).message}
          action={
            <Button variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      )}

      {!isLoading && !isError && users && users.length === 0 && (
        <EmptyState
          icon={UserCog}
          title="Only you, for now"
          description="Add your first colleague so they can help manage the hospital's navigation setup."
          action={
            <Button onClick={onCreate} className="gradient-teal text-primary-foreground">
              <Plus className="h-4 w-4" />
              Add a user
            </Button>
          }
        />
      )}

      {!isLoading && users && users.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y">
              {users.map((u) => {
                const isMe = u.id === myId;
                return (
                  <li
                    key={u.id}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">
                        {u.name.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">{u.name}</span>
                          {isMe && <Badge variant="outline">You</Badge>}
                          <Badge variant={u.role === 'admin' ? 'primary' : 'outline'}>
                            {u.role}
                          </Badge>
                          {!u.isActive && <Badge variant="destructive">Suspended</Badge>}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                      </div>
                    </div>

                    <div className="hidden flex-col items-end text-xs text-muted-foreground md:flex">
                      <span>Last login: {formatRelative(u.lastLoginAt)}</span>
                      <span>Joined: {formatRelative(u.createdAt)}</span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onEdit(u)}
                        aria-label={`Edit ${u.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setPendingDelete(u)}
                        disabled={isMe}
                        aria-label={`Delete ${u.name}`}
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive disabled:text-muted-foreground"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      <UserDialog open={dialogOpen} onOpenChange={setDialogOpen} user={editing} />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        title={pendingDelete ? `Remove ${pendingDelete.name}?` : 'Remove user'}
        description="They'll lose access immediately. Their audit log entries stay for record-keeping."
        confirmLabel="Remove user"
        onConfirm={onConfirmDelete}
        isLoading={deleteMutation.isPending}
      />
    </>
  );
}

function ListSkeleton() {
  return (
    <Card>
      <CardContent className="divide-y p-0">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-9 w-9 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56" />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
