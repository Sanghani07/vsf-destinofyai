import { Router } from 'express';
import { z } from 'zod';
import { publicNavigateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { env } from '../config/env.js';
import { googleEnabled, googleSignIn, otpEnabled, publicVisitor, requestOtp, requireVisitor, verifyOtp } from '../services/visitors/visitorService.js';

// Visitor sign-in (no password): details → 6-digit code by SMS → signed in.
//   POST /api/public/events/:slug/visitor/otp     { name, institute, phone, email }
//   POST /api/public/events/:slug/visitor/verify  { phone, otp }  → { token, visitor }
//   GET  /api/public/events/:slug/visitor/me      (Bearer token)  → { visitor }

export const publicVisitorRouter = Router();
publicVisitorRouter.use(publicNavigateLimiter);

// Does sign-in ask for an SMS code? (No while no SMS service is set up.)
publicVisitorRouter.get('/:slug/visitor/config', (_req, res) => {
  res.json({
    otp: otpEnabled(),
    // Set → the website shows only the Google buttons (Parul / any account).
    googleClientId: googleEnabled() ? env.GOOGLE_CLIENT_ID : null,
    parulDomain: env.PARUL_EMAIL_DOMAIN,
  });
});

// Google sign-in: { accessToken, parul } → { token, visitor }
publicVisitorRouter.post('/:slug/visitor/google', asyncHandler(async (req, res) => {
  const body = z.object({ accessToken: z.string().min(10).max(4096), parul: z.boolean().default(false) }).parse(req.body);
  res.json(await googleSignIn(req.params.slug, body));
}));

publicVisitorRouter.post('/:slug/visitor/otp', asyncHandler(async (req, res) => {
  // mode "signup": a new visitor (all details). mode "login": a registered
  // visitor (mobile + email only). No mode: the older one-form sign-in.
  const login = req.body?.mode === 'login';
  const body = z.object({
    mode: z.enum(['signup', 'login']).optional(),
    name: login ? z.string().trim().max(120).optional() : z.string().trim().min(2, 'Please enter your full name').max(120),
    institute: login ? z.string().trim().max(200).optional() : z.string().trim().min(2, 'Please enter your institute').max(200),
    phone: z.string().trim().max(20),
    email: z.string().trim().email('Please enter a valid email').max(200),
  }).parse(req.body);
  res.json(await requestOtp(req.params.slug, body));
}));

publicVisitorRouter.post('/:slug/visitor/verify', asyncHandler(async (req, res) => {
  const body = z.object({
    phone: z.string().trim().max(20),
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  }).parse(req.body);
  res.json(await verifyOtp(req.params.slug, body));
}));

publicVisitorRouter.get('/:slug/visitor/me', requireVisitor, (req, res) => {
  res.json({ visitor: publicVisitor(req.visitor) });
});
