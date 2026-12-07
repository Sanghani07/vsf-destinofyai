import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  userCreateSchema,
  userUpdateSchema,
  userRoles,
  type UserCreateInput,
  type UserUpdateInput,
} from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCreateUser, useUpdateUser } from '@/hooks/useUsers';
import { extractApiError } from '@/lib/api';
import type { HospitalUser } from '@/lib/api/users';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user?: HospitalUser | null;
}

export function UserDialog({ open, onOpenChange, user }: Props) {
  const isEdit = Boolean(user);
  const schema = isEdit ? userUpdateSchema : userCreateSchema;

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: isEdit
      ? { name: user?.name ?? '', role: user?.role ?? 'admin', isActive: user?.isActive ?? true }
      : { email: '', name: '', role: 'admin', password: '' },
  });

  useEffect(() => {
    if (!open) return;
    form.reset(
      isEdit
        ? { name: user?.name ?? '', role: user?.role ?? 'admin', isActive: user?.isActive ?? true }
        : { email: '', name: '', role: 'admin', password: '' },
    );
  }, [open, user, isEdit, form]);

  const create = useCreateUser();
  const update = useUpdateUser();

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      if (isEdit && user) {
        await update.mutateAsync({ id: user.id, input: values as UserUpdateInput });
        toast.success('User updated');
      } else {
        await create.mutateAsync(values as UserCreateInput);
        toast.success('User created — share the password with them');
      }
      onOpenChange(false);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const submitting = create.isPending || update.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit user' : 'New hospital user'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Update this user\'s details. Their email stays the same.'
              : 'Create an admin or staff account. You set the initial password — share it with the user out-of-band.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          {!isEdit && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-email">Email</Label>
              <Input
                id="user-email"
                type="email"
                autoComplete="email"
                placeholder="staff@hospital.com"
                {...form.register('email' as 'email')}
              />
              {form.formState.errors.email && (
                <p className="text-xs text-destructive">
                  {String(form.formState.errors.email?.message)}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-name">Full name</Label>
            <Input id="user-name" autoFocus={isEdit} {...form.register('name')} />
            {form.formState.errors.name && (
              <p className="text-xs text-destructive">
                {String(form.formState.errors.name?.message)}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="user-role">Role</Label>
            <select
              id="user-role"
              className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...form.register('role')}
            >
              {userRoles.map((r) => (
                <option key={r} value={r}>
                  {r === 'admin' ? 'Admin (full access)' : 'Staff (limited)'}
                </option>
              ))}
            </select>
          </div>

          {!isEdit && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="user-password">Initial password</Label>
              <Input
                id="user-password"
                type="text"
                placeholder="At least 8 chars, mix of upper/lower/number"
                {...form.register('password' as 'password')}
              />
              {form.formState.errors.password && (
                <p className="text-xs text-destructive">
                  {String(form.formState.errors.password?.message)}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                The user can change this from their Settings page once they sign in.
              </p>
            </div>
          )}

          {isEdit && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                {...form.register('isActive' as 'isActive')}
              />
              Active (uncheck to suspend sign-in for this user)
            </label>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="gradient-teal text-primary-foreground"
            >
              {submitting ? 'Saving…' : isEdit ? 'Save changes' : 'Create user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
