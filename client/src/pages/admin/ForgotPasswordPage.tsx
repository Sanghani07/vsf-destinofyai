import { forwardRef, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@destinofy/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/components/public/AuthLayout';
import { isSuperAdmin, useAuthStore } from '@/stores/authStore';
import { api, extractApiError } from '@/lib/api';

const resetSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Z]/, 'Must include an uppercase letter')
    .regex(/[a-z]/, 'Must include a lowercase letter')
    .regex(/[0-9]/, 'Must include a number'),
});
type ResetInput = z.infer<typeof resetSchema>;

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const hydrate = useAuthStore((s) => s.hydrate);
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [resending, setResending] = useState(false);
  // Seconds left before "Resend code" becomes clickable again.
  const [resendIn, setResendIn] = useState(0);

  // Ticks the resend cooldown down once a second; stops itself at 0.
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const emailForm = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const resetForm = useForm<ResetInput>({
    resolver: zodResolver(resetSchema),
    defaultValues: { otp: '', newPassword: '' },
  });

  // The server returns ok regardless of whether the email exists, so we
  // can't tell the user "we sent a code" with certainty. We say "if an
  // account exists" — that's both honest and non-enumerating.
  const submitEmail = emailForm.handleSubmit(async (values) => {
    try {
      await api.post('/api/auth/forgot-password', values);
      setEmail(values.email);
      setStep('reset');
      setResendIn(30);
      toast.success(`If an account exists for ${values.email}, we've sent a code.`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const submitReset = resetForm.handleSubmit(async (values) => {
    try {
      // The reset endpoint mints fresh cookies on success — the OTP
      // already proved control of the email, so we land the user
      // straight in their dashboard.
      await api.post('/api/auth/reset-password', { email, ...values });
      await hydrate();
      const user = useAuthStore.getState().user;
      toast.success('Password updated — signed in.');
      navigate(isSuperAdmin(user) ? '/destinofy-control' : '/admin', { replace: true });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const resend = async () => {
    if (!email) return;
    setResending(true);
    try {
      await api.post('/api/auth/forgot-password', { email });
      setResendIn(30);
      toast.success('If an account exists, a new code has been sent.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Forgot password"
      headline="Back into your dashboard, fast."
      subline="We'll email a 6-digit code to your registered address so you can set a new password."
      bullets={[
        'Codes expire in 5 minutes',
        'Old passwords stop working immediately',
        "We won't reveal whether an email is registered",
      ]}
    >
      {step === 'email' ? (
        <>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
            <p className="text-sm text-muted-foreground">
              Enter the email associated with your admin account.
            </p>
          </div>

          <form onSubmit={submitEmail} className="mt-4 flex flex-col gap-3" noValidate>
            <Field
              id="email"
              type="email"
              label="Email"
              autoComplete="email"
              placeholder="you@hospital.com"
              error={emailForm.formState.errors.email?.message}
              {...emailForm.register('email')}
            />
            <Button
              type="submit"
              disabled={emailForm.formState.isSubmitting}
              className="mt-2 gradient-teal text-primary-foreground"
            >
              {emailForm.formState.isSubmitting ? 'Sending code…' : 'Send reset code'}
            </Button>
          </form>
        </>
      ) : (
        <>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">Enter your new password</h1>
            <p className="text-sm text-muted-foreground">
              If <span className="font-medium">{email}</span> is registered, a 6-digit code is on
              its way. The code expires in 5 minutes.
            </p>
          </div>

          <form onSubmit={submitReset} className="mt-4 flex flex-col gap-3" noValidate>
            <Field
              id="otp"
              label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              error={resetForm.formState.errors.otp?.message}
              {...resetForm.register('otp')}
            />
            <Field
              id="newPassword"
              type="password"
              label="New password"
              autoComplete="new-password"
              hint="At least 8 characters with upper, lower and number."
              error={resetForm.formState.errors.newPassword?.message}
              {...resetForm.register('newPassword')}
            />
            <Button
              type="submit"
              disabled={resetForm.formState.isSubmitting}
              className="mt-2 gradient-teal text-primary-foreground"
            >
              {resetForm.formState.isSubmitting ? 'Updating password…' : 'Set new password'}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between text-sm">
            <button
              type="button"
              onClick={() => setStep('email')}
              className="text-muted-foreground hover:text-foreground"
            >
              ← Use a different email
            </button>
            <button
              type="button"
              onClick={resend}
              disabled={resending || resendIn > 0}
              className="font-medium text-primary hover:text-primary/80 disabled:opacity-60"
            >
              {resending
                ? 'Sending…'
                : resendIn > 0
                  ? `Resend code in ${resendIn}s`
                  : 'Resend code'}
            </button>
          </div>
        </>
      )}

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Remembered it?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>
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
