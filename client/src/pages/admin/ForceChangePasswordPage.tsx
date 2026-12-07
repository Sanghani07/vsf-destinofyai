import { forwardRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { changePasswordSchema, type ChangePasswordInput } from '@destinofy/shared';
import { toast } from 'sonner';
import { ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/components/public/AuthLayout';
import { isSuperAdmin, useAuthStore } from '@/stores/authStore';
import { authApi } from '@/lib/api/auth';
import { extractApiError } from '@/lib/api';

// Reached only when the server tells us the account must rotate its
// password before doing anything else. The page is intentionally not
// linked from anywhere — RouteGuard redirects here.
export function ForceChangePasswordPage() {
  const navigate = useNavigate();
  const hydrate = useAuthStore((s) => s.hydrate);
  const user = useAuthStore((s) => s.user);

  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await authApi.changePassword(values);
      // Re-fetch /me so forcePasswordChange flips to false in store and
      // RouteGuard stops bouncing us back here.
      await hydrate();
      toast.success('Password updated — you are signed in.');
      navigate(isSuperAdmin(user) ? '/destinofy-control' : '/admin', { replace: true });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  return (
    <AuthLayout
      eyebrow="One last step"
      headline="Set your own password."
      subline="Your account was created with a temporary password. Pick a new one to continue."
      bullets={[
        'Min 8 chars with upper, lower and number',
        'Old password stops working immediately',
        'You can change it again any time from Settings',
      ]}
    >
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 rounded-full bg-warning/10 px-3 py-1 text-xs font-medium text-warning">
          <ShieldAlert className="h-3.5 w-3.5" /> Action required
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Change your password</h1>
        <p className="text-sm text-muted-foreground">
          You'll be signed out after the change. Sign back in with the new password.
        </p>
      </div>

      <form onSubmit={onSubmit} className="mt-6 flex flex-col gap-4" noValidate>
        <Field
          id="currentPassword"
          type="password"
          label="Temporary password"
          autoComplete="current-password"
          error={form.formState.errors.currentPassword?.message}
          {...form.register('currentPassword')}
        />
        <Field
          id="newPassword"
          type="password"
          label="New password"
          autoComplete="new-password"
          hint="At least 8 characters with upper, lower and number."
          error={form.formState.errors.newPassword?.message}
          {...form.register('newPassword')}
        />
        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          className="mt-2 gradient-teal text-primary-foreground"
        >
          {form.formState.isSubmitting ? 'Updating password…' : 'Set new password'}
        </Button>
      </form>
    </AuthLayout>
  );
}

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
}

const Field = forwardRef<HTMLInputElement, FieldProps>(
  ({ id, label, error, hint, type, ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {type === 'password' ? (
        <PasswordInput id={id} ref={ref} {...props} />
      ) : (
        <Input id={id} ref={ref} type={type} {...props} />
      )}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  ),
);
Field.displayName = 'Field';
