import 'dotenv/config';
import { z } from 'zod';

const truthy = (v) => v === 'true' || v === '1';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  PUBLIC_URL: z.string().url().default('http://localhost:4000'),

  MONGODB_URI: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 chars'),
  JWT_ACCESS_TTL_MIN: z.coerce.number().int().positive().default(15),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(2),

  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: z.string().optional(),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),

  ALLOW_REGISTRATION: z.string().optional(),
  // Dev convenience: sign in with email + password only, no emailed OTP.
  // Ignored when NODE_ENV=production.
  SKIP_LOGIN_OTP: z.string().optional(),

  SUPERADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  SUPERADMIN_PASSWORD: z.string().optional(),
  SUPERADMIN_NAME: z.string().default('DestinofyAI Operator'),
  // When true, every boot resets the SUPERADMIN_EMAIL account to
  // SUPERADMIN_PASSWORD (active, unlocked, no forced change) — a fixed
  // operator login that survives DB resets and in-app password changes.
  SUPERADMIN_STATIC_PASSWORD: z.string().optional(),

  // Fixed hospital-admin test login, re-applied on every boot (see
  // services/auth/seedStaticAdmin.js). Leave blank to disable.
  STATIC_ADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
  STATIC_ADMIN_PASSWORD: z.string().optional(),
  STATIC_ADMIN_NAME: z.string().default('Test Hospital Admin'),
  STATIC_ADMIN_HOSPITAL: z.string().default('Destinofy Test Hospital'),

  // When "true", the API also serves the built website (client/dist) on its
  // own port — one address for both, used for the public link (`./start-local.sh live`).
  SERVE_CLIENT: z.string().optional(),

  CONTACT_EMAIL: z.string().email().optional().or(z.literal('')),

  // Visitor sign-in with Google (OAuth client ID, Web application). When set,
  // the visitor website offers only "Login with Parul mail ID" and "Login with Google".
  GOOGLE_CLIENT_ID: z.string().optional(),
  // Email domain accepted by "Login with Parul mail ID".
  PARUL_EMAIL_DOMAIN: z.string().default('paruluniversity.ac.in'),

  RESEND_API_KEY: z.string().optional(),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_VISION_MODEL: z.string().default('gpt-4o'),
  OPENAI_CHAT_MODEL: z.string().default('gpt-4o-mini'),

  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_UPLOAD_FOLDER: z.string().default('destinofy'),

  // SMTP — when MAIL_HOST is empty, mailer falls back to console logging
  // so dev works without an SMTP account. Production should set all four.
  MAIL_HOST: z.string().optional(),
  MAIL_PORT: z.coerce.number().int().positive().default(587),
  MAIL_USER: z.string().optional(),
  MAIL_PASS: z.string().optional(),
  MAIL_FROM_NAME: z.string().default('DestinofyAI'),
  // SMS for visitor sign-in codes. SMS_PROVIDER: 2factor | fast2sms | twilio.
  // Empty = no SMS is sent (development prints the code to the server log).
  SMS_PROVIDER: z.enum(['2factor', 'fast2sms', 'twilio', '']).optional().default(''),
  SMS_API_KEY: z.string().optional(),          // 2Factor / Fast2SMS API key
  SMS_TEMPLATE: z.string().optional(),         // 2Factor OTP template name (optional)
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),          // Twilio sender number, e.g. +1415…
  // Blank is allowed (the .env.example ships it empty) — falls back to MAIL_USER.
  MAIL_FROM_EMAIL: z.string().email().optional().or(z.literal('')),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;

export const env = {
  ...raw,
  COOKIE_SECURE: truthy(raw.COOKIE_SECURE),
  ALLOW_REGISTRATION: truthy(raw.ALLOW_REGISTRATION),
  SKIP_LOGIN_OTP: raw.NODE_ENV !== 'production' && truthy(raw.SKIP_LOGIN_OTP),
  SUPERADMIN_STATIC_PASSWORD: truthy(raw.SUPERADMIN_STATIC_PASSWORD),
  SERVE_CLIENT: truthy(raw.SERVE_CLIENT),
  isProd: raw.NODE_ENV === 'production',
  isDev: raw.NODE_ENV === 'development',
  isTest: raw.NODE_ENV === 'test',
};
