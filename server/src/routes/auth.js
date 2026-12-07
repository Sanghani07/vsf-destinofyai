import { Router } from 'express';
import {
  adminLoginSchema,
  forgotPasswordSchema,
  loginVerifyOtpSchema,
  resetPasswordSchema,
  sendOtpSchema,
} from '@destinofy/shared';
import { validate } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  changePassword,
  forgotPassword,
  login,
  loginVerify,
  logout,
  me,
  refresh,
  requestOtp,
  resetPassword,
} from '../controllers/authController.js';

export const authRouter = Router();

// OTP issuance — only password-reset is public; signup is no longer
// self-service. Hospitals are onboarded by super-admin only.
authRouter.post(
  '/send-otp',
  authLimiter,
  validate(sendOtpSchema, 'body'),
  asyncHandler(requestOtp),
);

// Unified two-step sign-in. Same endpoint for hospital admins and
// super-admins — the server picks the right kind from the email lookup.
authRouter.post(
  '/login',
  authLimiter,
  validate(adminLoginSchema, 'body'),
  asyncHandler(login),
);
authRouter.post(
  '/login/verify',
  authLimiter,
  validate(loginVerifyOtpSchema, 'body'),
  asyncHandler(loginVerify),
);

// Password reset flow (OTP-based, not link-based).
authRouter.post(
  '/forgot-password',
  authLimiter,
  validate(forgotPasswordSchema, 'body'),
  asyncHandler(forgotPassword),
);
authRouter.post(
  '/reset-password',
  authLimiter,
  validate(resetPasswordSchema, 'body'),
  asyncHandler(resetPassword),
);

authRouter.post('/refresh', authLimiter, asyncHandler(refresh));
authRouter.post('/logout', optionalAuth, asyncHandler(logout));
authRouter.get('/me', requireAuth, asyncHandler(me));
authRouter.post('/change-password', requireAuth, asyncHandler(changePassword));
