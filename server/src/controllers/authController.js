import { Types } from 'mongoose';
import {
  adminLoginSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginVerifyOtpSchema,
  resetPasswordSchema,
  sendOtpSchema,
} from '@destinofy/shared';
import {
  completeLogin,
  completePasswordReset,
  getMe,
  startLogin,
  startPasswordReset,
} from '../services/auth/authService.js';
import { changePassword as changePasswordService } from '../services/users/passwordService.js';
import { recordAudit } from '../services/audit.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  isJtiRevoked,
  revokeJti,
  tokenTtl,
} from '../services/auth/tokens.js';
import {
  REFRESH_COOKIE,
  clearAuthCookies,
  setAccessCookie,
  setRefreshCookie,
} from '../services/auth/cookies.js';
import { HttpError } from '../utils/httpError.js';
import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import { Tenant } from '../models/Tenant.js';
import { SuperAdmin } from '../models/SuperAdmin.js';

// Step 1 of the unified sign-in flow. Works for both hospital admins
// and super-admins — the service figures out which by email.
// With SKIP_LOGIN_OTP (dev only) startLogin returns the principal and we
// sign in right here instead of waiting for step 2.
export async function login(req, res) {
  const input = adminLoginSchema.parse(req.body);
  const result = await startLogin(input);
  if (result) {
    await issueLoginSession(req, res, result, { requiresOtp: false });
    return;
  }
  res.json({ requiresOtp: true });
}

// Step 2 — verify OTP, issue cookies, return role-shaped principal.
// The response includes `kind` so the client knows where to redirect.
export async function loginVerify(req, res) {
  const input = loginVerifyOtpSchema.parse(req.body);
  const result = await completeLogin(input);
  await issueLoginSession(req, res, result);
}

async function issueLoginSession(req, res, result, extra = {}) {
  if (result.kind === 'super_admin') {
    const { sa } = result;
    const subject = {
      kind: 'super_admin',
      userId: String(sa._id),
      tokenVersion: sa.tokenVersion ?? 0,
    };
    setAccessCookie(res, signAccessToken(subject).token);
    setRefreshCookie(res, signRefreshToken(subject).token);

    await AuditLog.create({
      tenantId: null,
      actorId: sa._id,
      actorRole: 'super_admin',
      action: 'auth.superadmin.login',
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
    });

    res.json({
      ...extra,
      kind: 'super_admin',
      user: { id: String(sa._id), email: sa.email, name: sa.name, isSuperAdmin: true },
    });
    return;
  }

  const { user, tenant } = result;
  const subject = {
    kind: 'user',
    userId: String(user._id),
    tenantId: String(user.tenantId),
    role: user.role,
    tokenVersion: user.tokenVersion ?? 0,
  };
  setAccessCookie(res, signAccessToken(subject).token);
  setRefreshCookie(res, signRefreshToken(subject).token);

  await AuditLog.create({
    tenantId: user.tenantId,
    actorId: user._id,
    actorRole: user.role,
    action: 'auth.login',
    ip: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
  });

  res.json({
    ...extra,
    kind: 'user',
    user: {
      id: String(user._id),
      tenantId: String(user.tenantId),
      email: user.email,
      name: user.name,
      role: user.role,
    },
    tenant: { id: String(tenant._id), name: tenant.name, slug: tenant.slug },
  });
}

export async function refresh(req, res) {
  const token = req.cookies[REFRESH_COOKIE];
  if (!token) throw HttpError.unauthorized('Missing refresh token');

  const payload = verifyRefreshToken(token);
  if (await isJtiRevoked(payload.jti)) {
    throw HttpError.unauthorized('Refresh token has been revoked');
  }

  // Rotation: blacklist the old jti immediately.
  await revokeJti(payload.jti, tokenTtl.refreshSec);

  let subject;
  if (payload.kind === 'user') {
    // Re-fetch user/tenant to make sure account is still active and to embed fresh claims.
    const user = await User.findById(payload.sub).lean();
    if (!user || !user.isActive) throw HttpError.unauthorized('Account no longer active');
    if ((user.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      throw HttpError.unauthorized('Session is no longer valid — please sign in again');
    }
    const tenant = await Tenant.findById(user.tenantId).lean();
    if (!tenant || !tenant.isActive) throw HttpError.forbidden('Hospital account is disabled');
    subject = {
      kind: 'user',
      userId: String(user._id),
      tenantId: String(user.tenantId),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
    };
  } else {
    const sa = await SuperAdmin.findById(payload.sub).lean();
    if (!sa || !sa.isActive) throw HttpError.unauthorized('Account no longer active');
    if ((sa.tokenVersion ?? 0) !== (payload.tv ?? 0)) {
      throw HttpError.unauthorized('Session is no longer valid — please sign in again');
    }
    subject = {
      kind: 'super_admin',
      userId: String(sa._id),
      tokenVersion: sa.tokenVersion ?? 0,
    };
  }

  const access = signAccessToken(subject);
  const refreshTok = signRefreshToken(subject);
  setAccessCookie(res, access.token);
  setRefreshCookie(res, refreshTok.token);

  res.json({ ok: true });
}

export async function logout(req, res) {
  if (req.auth) {
    await revokeJti(req.auth.jti, tokenTtl.refreshSec).catch(() => undefined);
  }
  // Best-effort revoke the refresh token's jti by parsing it (don't fail if invalid).
  const refreshTok = req.cookies[REFRESH_COOKIE];
  if (refreshTok) {
    try {
      const payload = verifyRefreshToken(refreshTok);
      await revokeJti(payload.jti, tokenTtl.refreshSec);
    } catch {
      // ignore
    }
  }
  clearAuthCookies(res);
  res.json({ ok: true });
}

export async function me(req, res) {
  if (!req.auth) throw HttpError.unauthorized();
  if (!Types.ObjectId.isValid(req.auth.userId)) {
    throw HttpError.unauthorized();
  }
  const result = await getMe(req.auth.userId, req.auth.kind);
  res.json(result);
}

// Change password from an already-authenticated session. The service
// bumps tokenVersion (killing every OTHER device's session); we then
// re-issue cookies for THIS session with the new version so the caller
// stays signed in — no need to send them through password + OTP again.
export async function changePassword(req, res) {
  if (!req.auth) throw HttpError.unauthorized();
  const input = changePasswordSchema.parse(req.body);
  const { tokenVersion } = await changePasswordService({
    userId: req.auth.userId,
    kind: req.auth.kind,
    currentPassword: input.currentPassword,
    newPassword: input.newPassword,
  });

  const subject =
    req.auth.kind === 'super_admin'
      ? { kind: 'super_admin', userId: req.auth.userId, tokenVersion }
      : {
          kind: 'user',
          userId: req.auth.userId,
          tenantId: req.auth.tenantId,
          role: req.auth.role,
          tokenVersion,
        };
  setAccessCookie(res, signAccessToken(subject).token);
  setRefreshCookie(res, signRefreshToken(subject).token);

  recordAudit(req, 'auth.password.change', req.auth.userId);
  res.json({ ok: true });
}

// Request a reset OTP. The only public OTP purpose left after closing
// down self-registration. Routed through startPasswordReset so the
// response doesn't leak whether the email belongs to a real account.
export async function requestOtp(req, res) {
  const input = sendOtpSchema.parse(req.body);
  await startPasswordReset({ email: input.email });
  res.json({ ok: true });
}

// Forgot-password: always returns ok, even if the email isn't registered.
export async function forgotPassword(req, res) {
  const input = forgotPasswordSchema.parse(req.body);
  await startPasswordReset({ email: input.email });
  res.json({ ok: true });
}

// Reset-password: verifies OTP, sets the new password, AND signs the
// account in. Works for both hospital admins and super-admins. The OTP
// already proved control of the email and they just chose a brand-new
// password — making them go through password + login OTP again would
// be theatre, not security.
export async function resetPassword(req, res) {
  const input = resetPasswordSchema.parse(req.body);
  const result = await completePasswordReset(input);

  if (result.kind === 'super_admin') {
    const { sa } = result;
    const subject = {
      kind: 'super_admin',
      userId: String(sa._id),
      tokenVersion: sa.tokenVersion ?? 0,
    };
    setAccessCookie(res, signAccessToken(subject).token);
    setRefreshCookie(res, signRefreshToken(subject).token);

    recordAudit(req, 'auth.password.reset', input.email);

    res.json({
      kind: 'super_admin',
      user: { id: String(sa._id), email: sa.email, name: sa.name, isSuperAdmin: true },
    });
    return;
  }

  const { user, tenant } = result;
  const subject = {
    kind: 'user',
    userId: String(user._id),
    tenantId: String(user.tenantId),
    role: user.role,
    tokenVersion: user.tokenVersion ?? 0,
  };
  setAccessCookie(res, signAccessToken(subject).token);
  setRefreshCookie(res, signRefreshToken(subject).token);

  recordAudit(req, 'auth.password.reset', input.email);

  res.json({
    kind: 'user',
    user: {
      id: String(user._id),
      tenantId: String(user.tenantId),
      email: user.email,
      name: user.name,
      role: user.role,
    },
    tenant: { id: String(tenant._id), name: tenant.name, slug: tenant.slug },
  });
}
