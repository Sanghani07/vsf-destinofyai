import { z } from 'zod';

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Z]/, 'Must include an uppercase letter')
  .regex(/[a-z]/, 'Must include a lowercase letter')
  .regex(/[0-9]/, 'Must include a number');

const otpRule = z.string().regex(/^\d{6}$/, 'OTP must be 6 digits');

// 'reset' is for forgot-password; 'login' is for the 2FA step that
// follows a successful password check. Signup is no longer self-service.
export const otpPurposes = ['reset', 'login'] as const;
export type OtpPurpose = (typeof otpPurposes)[number];

// Sign-in only checks shape — the bcrypt compare decides. No length floor
// here so env-configured static logins shorter than the create-time
// passwordRule (e.g. STATIC_ADMIN_PASSWORD) can still sign in.
export const adminLoginSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(1, 'Password is required').max(128),
});
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

// Step 2 of login: caller submits the OTP that was emailed after the
// password check. The email is repeated for symmetry with the OTP store
// — the frontend keeps it in state between the two steps.
export const loginVerifyOtpSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  otp: otpRule,
});
export type LoginVerifyOtpInput = z.infer<typeof loginVerifyOtpSchema>;

// Schema used by the super-admin endpoint that onboards a hospital.
// Public self-registration was removed — hospitals are created by ops only.
export const createTenantWithAdminSchema = z.object({
  hospitalName: z.string().min(2).max(120).trim(),
  name: z.string().min(2).max(80).trim(),
  email: z.string().email().toLowerCase().trim(),
});
export type CreateTenantWithAdminInput = z.infer<typeof createTenantWithAdminSchema>;

// Adding another super-admin from the operator console.
export const createSuperAdminSchema = z.object({
  name: z.string().min(2).max(80).trim(),
  email: z.string().email().toLowerCase().trim(),
});
export type CreateSuperAdminInput = z.infer<typeof createSuperAdminSchema>;

export const superAdminLoginSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  password: z.string().min(8).max(128),
});
export type SuperAdminLoginInput = z.infer<typeof superAdminLoginSchema>;

export const sendOtpSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  purpose: z.enum(otpPurposes),
});
export type SendOtpInput = z.infer<typeof sendOtpSchema>;

export const forgotPasswordSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
});
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  otp: otpRule,
  newPassword: passwordRule,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
