import { forwardRef, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { adminLoginSchema, type AdminLoginInput } from '@destinofy/shared';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { AuthLayout } from '@/components/public/AuthLayout';
import { isSuperAdmin, useAuthStore } from '@/stores/authStore';
import { api, extractApiError } from '@/lib/api';

const otpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your email'),
});
type OtpInput = z.infer<typeof otpSchema>;

// Single sign-in page for every role. The backend decides whether the
// email belongs to a hospital admin or a super-admin; this page reads
// the verify response and redirects accordingly.
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isHydrated, hydrate, startLogin, verifyLogin } = useAuthStore();

  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [email, setEmail] = useState('');
  const [resending, setResending] = useState(false);
  // Seconds left before "Resend code" becomes clickable again. Set to 60
  // whenever a code is sent; counts down to 0.
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (!isHydrated) void hydrate();
  }, [isHydrated, hydrate]);

  // Ticks the resend cooldown down once a second. Re-scheduling on every
  // change keeps it to a single timer; it stops itself at 0.
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  useEffect(() => {
    if (!user) return;
    if (isSuperAdmin(user)) {
      navigate('/destinofy-control', { replace: true });
    } else {
      const target = (location.state as { from?: { pathname: string } } | null)?.from?.pathname;
      navigate(target ?? '/admin', { replace: true });
    }
  }, [user, navigate, location.state]);

  const credForm = useForm<AdminLoginInput>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const otpForm = useForm<OtpInput>({
    resolver: zodResolver(otpSchema),
    defaultValues: { otp: '' },
  });

  const submitCredentials = credForm.handleSubmit(async (values) => {
    try {
      const kind = await startLogin(values);
      if (kind) {
        toast.success('Welcome back');
        navigate(kind === 'super_admin' ? '/destinofy-control' : '/admin', { replace: true });
        return;
      }
      setEmail(values.email);
      setStep('otp');
      otpForm.reset({ otp: '' });
      setResendIn(30);
      toast.success(`We sent a 6-digit code to ${values.email}`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const submitOtp = otpForm.handleSubmit(async ({ otp }) => {
    try {
      const kind = await verifyLogin({ email, otp });
      toast.success('Welcome back');
      navigate(kind === 'super_admin' ? '/destinofy-control' : '/admin', { replace: true });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  });

  const resend = async () => {
    const values = credForm.getValues();
    if (!values.email || !values.password) {
      toast.error('Please re-enter your credentials');
      setStep('credentials');
      return;
    }
    setResending(true);
    try {
      await api.post('/api/auth/login', values);
      setResendIn(30);
      toast.success('New code sent');
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      backHref="/"
      backLabel="Back to home"
      eyebrow="Sign in"
      headline="One sign-in for every role."
      subline="Hospital admins and DestinofyAI ops use the same login. Your role is detected from your account."
      bullets={[
        'Two-factor sign-in for every session',
        'Strict per-hospital data isolation',
        'Audit-logged actions',
      ]}
    >
      {step === 'credentials' ? (
        <>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
            <p className="text-sm text-muted-foreground">
              Enter your email and password. We'll email a 6-digit code to finish signing in.
            </p>
          </div>

          <form onSubmit={submitCredentials} className="mt-8 flex flex-col gap-4" noValidate>
            <Field
              id="email"
              type="email"
              label="Email"
              autoComplete="email"
              placeholder="you@hospital.com"
              error={credForm.formState.errors.email?.message}
              {...credForm.register('email')}
            />
            <Field
              id="password"
              type="password"
              label="Password"
              autoComplete="current-password"
              error={credForm.formState.errors.password?.message}
              {...credForm.register('password')}
            />

            <div className="-mt-2 text-right text-sm">
              <Link
                to="/admin/forgot-password"
                className="font-medium text-primary hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              disabled={credForm.formState.isSubmitting}
              className="mt-2 gradient-teal text-primary-foreground"
            >
              {credForm.formState.isSubmitting ? 'Sending code…' : 'Continue'}
            </Button>
          </form>
        </>
      ) : (
        <>
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">Enter your code</h1>
            <p className="text-sm text-muted-foreground">
              We sent a 6-digit code to <span className="font-medium">{email}</span>. The code
              expires in 5 minutes.
            </p>
          </div>

          <form onSubmit={submitOtp} className="mt-8 flex flex-col gap-4" noValidate>
            <Field
              id="otp"
              label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="123456"
              error={otpForm.formState.errors.otp?.message}
              {...otpForm.register('otp')}
            />
            <Button
              type="submit"
              disabled={otpForm.formState.isSubmitting}
              className="mt-2 gradient-teal text-primary-foreground"
            >
              {otpForm.formState.isSubmitting ? 'Verifying…' : 'Verify & sign in'}
            </Button>
          </form>

          <div className="mt-4 flex items-center justify-between text-sm">
            <button
              type="button"
              onClick={() => setStep('credentials')}
              className="text-muted-foreground hover:text-foreground"
            >
              ← Use a different account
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

      <p className="mt-8 text-center text-xs text-muted-foreground">
        Hospitals onboard via DestinofyAI ops. Need an account?{' '}
        <a
          href="mailto:hello@destinofy.ai"
          className="font-medium text-primary hover:underline"
        >
          Contact us
        </a>
        .
      </p>
    </AuthLayout>
  );
}

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  id: string;
  label: string;
  error?: string;
}

const Field = forwardRef<HTMLInputElement, FieldProps>(
  ({ id, label, error, type, ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {type === 'password' ? (
        <PasswordInput id={id} ref={ref} {...props} />
      ) : (
        <Input id={id} ref={ref} type={type} {...props} />
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  ),
);
Field.displayName = 'Field';
