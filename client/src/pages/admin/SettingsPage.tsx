import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
  changePasswordSchema,
  tenantUpdateSchema,
  type ChangePasswordInput,
  type TenantUpdateInput,
} from '@destinofy/shared';
import { Building2, KeyRound, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/admin/PageHeader';
import { useTenant, useUpdateTenant } from '@/hooks/useTenant';
import { authApi } from '@/lib/api/auth';
import { extractApiError } from '@/lib/api';

export function SettingsPage() {
  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your hospital profile and your sign-in credentials."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <HospitalCard />
        <PasswordCard />
      </div>
    </>
  );
}

function HospitalCard() {
  const { data: tenant, isLoading } = useTenant();
  const update = useUpdateTenant();

  const form = useForm<TenantUpdateInput>({
    resolver: zodResolver(tenantUpdateSchema),
    defaultValues: { name: '' },
  });

  useEffect(() => {
    if (tenant) form.reset({ name: tenant.name });
  }, [tenant, form]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      toast.success('Hospital details saved');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <CardTitle className="text-base">Hospital</CardTitle>
            <CardDescription>What patients and staff see across the app.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-9 w-32" />
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tenant-name">Hospital name</Label>
              <Input id="tenant-name" {...form.register('name')} />
              {form.formState.errors.name && (
                <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
              )}
            </div>
            {tenant && (
              <div className="rounded-lg bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">
                Slug: <span className="font-mono">{tenant.slug}</span> · created{' '}
                {new Date(tenant.createdAt).toLocaleDateString()}
              </div>
            )}
            <Button
              type="submit"
              disabled={update.isPending || !form.formState.isDirty}
              className="self-start gradient-teal text-primary-foreground"
            >
              {update.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function PasswordCard() {
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await authApi.changePassword(values);
      form.reset({ currentPassword: '', newPassword: '' });
      toast.success('Password updated.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <KeyRound className="h-4 w-4" />
          </span>
          <div>
            <CardTitle className="text-base">Change password</CardTitle>
            <CardDescription>
              You'll be signed out after the change — sign back in with your new password.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="current-password">Current password</Label>
            <PasswordInput
              id="current-password"
              autoComplete="current-password"
              {...form.register('currentPassword')}
            />
            {form.formState.errors.currentPassword && (
              <p className="text-xs text-destructive">
                {form.formState.errors.currentPassword.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-password">New password</Label>
            <PasswordInput
              id="new-password"
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
            {form.formState.errors.newPassword ? (
              <p className="text-xs text-destructive">
                {form.formState.errors.newPassword.message}
              </p>
            ) : (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ShieldCheck className="h-3 w-3" /> Min 8 characters with upper, lower, and a
                number.
              </p>
            )}
          </div>

          <Button
            type="submit"
            disabled={form.formState.isSubmitting}
            className="self-start gradient-teal text-primary-foreground"
          >
            {form.formState.isSubmitting ? 'Saving…' : 'Update password'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
