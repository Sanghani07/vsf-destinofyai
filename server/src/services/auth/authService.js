import bcrypt from '../../utils/password.js';
import { Tenant } from '../../models/Tenant.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { HttpError } from '../../utils/httpError.js';
import { sendOtp, verifyOtp } from './otpService.js';
import {
  assertNotLocked,
  recordFailedLogin,
  resetLoginAttempts,
} from './loginLockout.js';
import { sendMail } from '../../config/mail.js';
import { passwordChangedTemplate } from '../../mail/templates/passwordChanged.js';
import { logger } from '../../utils/logger.js';
import { env } from '../../config/env.js';

const BCRYPT_ROUNDS = 12;

function slugify(name) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function uniqueSlug(base) {
  let slug = base || `tenant-${Date.now().toString(36)}`;
  let n = 0;
  while (await Tenant.exists({ slug })) {
    n += 1;
    slug = `${base}-${n}`;
    if (n > 50) throw HttpError.server('Could not generate unique tenant slug');
  }
  return slug;
}

// Sequential create with manual rollback. Plain standalone Mongo doesn't
// support multi-document transactions; this keeps dev setup trivial (any
// Mongo, no replica set). The window between the two creates is tiny in
// practice, and the catch-block cleanup prevents orphan tenants.
//
// Caller is responsible for authorisation — this is only invoked by the
// super-admin onboarding endpoint or by test helpers. Public registration
// was removed to stop tenant spam.
export async function registerAdmin(input) {
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const slug = await uniqueSlug(slugify(input.hospitalName));

  const tenant = await Tenant.create({ name: input.hospitalName, slug });

  try {
    const existing = await User.findOne({ email: input.email, tenantId: tenant._id });
    if (existing) {
      await Tenant.deleteOne({ _id: tenant._id });
      throw HttpError.conflict('An account with this email already exists');
    }

    const user = await User.create({
      tenantId: tenant._id,
      email: input.email,
      passwordHash,
      name: input.name,
      role: 'admin',
      isActive: true,
    });

    return { tenantId: tenant._id, userId: user._id };
  } catch (err) {
    await Tenant.deleteOne({ _id: tenant._id }).catch(() => undefined);
    throw err;
  }
}

// Step 1 of sign-in: works for both hospital admins and super-admins.
// We look the email up in both collections — emails are kept disjoint
// across User/SuperAdmin (enforced in createTenantWithAdmin), so at most
// one match exists. Returns nothing on success — step 2 is required.
export async function startLogin(input) {
  // SuperAdmin first: it's the smaller set and we want ops accounts to
  // win in the unlikely case of a stale collision.
  const sa = await SuperAdmin.findOne({ email: input.email, isActive: true })
    .select('+passwordHash +failedLoginCount +lockedUntil')
    .lean();

  if (sa) {
    assertNotLocked(sa);
    const ok = await bcrypt.compare(input.password, sa.passwordHash);
    if (!ok) {
      await recordFailedLogin(SuperAdmin, sa._id);
      throw HttpError.unauthorized('Invalid email or password');
    }
    await resetLoginAttempts(SuperAdmin, sa._id);
    if (env.SKIP_LOGIN_OTP) return loadLoginPrincipal(input.email);
    await sendOtp({ email: input.email, purpose: 'login' });
    return;
  }

  const user = await User.findOne({ email: input.email, isActive: true })
    .select('+passwordHash +failedLoginCount +lockedUntil')
    .lean();
  if (!user) throw HttpError.unauthorized('Invalid email or password');

  assertNotLocked(user);
  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    await recordFailedLogin(User, user._id);
    throw HttpError.unauthorized('Invalid email or password');
  }

  const tenant = await Tenant.findById(user.tenantId).lean();
  if (!tenant || !tenant.isActive) throw HttpError.forbidden('Hospital account is disabled');

  await resetLoginAttempts(User, user._id);
  if (env.SKIP_LOGIN_OTP) return loadLoginPrincipal(input.email);
  await sendOtp({ email: input.email, purpose: 'login' });
}

// Step 2 of sign-in: verifies the OTP and returns the principal info the
// controller needs to mint cookies. `kind` lets the caller branch.
export async function completeLogin({ email, otp }) {
  await verifyOtp({ email, purpose: 'login', otp });
  return loadLoginPrincipal(email);
}

// Loads the account that just proved its credentials and stamps
// lastLoginAt. Shared by OTP verification and the SKIP_LOGIN_OTP path.
async function loadLoginPrincipal(email) {
  const sa = await SuperAdmin.findOne({ email, isActive: true }).lean();
  if (sa) {
    await SuperAdmin.updateOne({ _id: sa._id }, { $set: { lastLoginAt: new Date() } });
    return { kind: 'super_admin', sa };
  }

  const user = await User.findOne({ email, isActive: true }).lean();
  if (!user) throw HttpError.unauthorized('Account not found');

  const tenant = await Tenant.findById(user.tenantId).lean();
  if (!tenant || !tenant.isActive) throw HttpError.forbidden('Hospital account is disabled');

  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  return { kind: 'user', user, tenant };
}

export async function getMe(userId, kind) {
  if (kind === 'super_admin') {
    const sa = await SuperAdmin.findById(userId).lean();
    if (!sa) throw HttpError.unauthorized('Account not found');
    return {
      user: {
        id: String(sa._id),
        email: sa.email,
        name: sa.name,
        isSuperAdmin: true,
        forcePasswordChange: !!sa.forcePasswordChange,
        isPrimary: !!sa.isPrimary,
      },
    };
  }
  const user = await User.findById(userId).lean();
  if (!user || !user.isActive) throw HttpError.unauthorized('Account not found');
  const tenant = await Tenant.findById(user.tenantId).lean();
  if (!tenant || !tenant.isActive) throw HttpError.forbidden('Hospital account is disabled');
  return {
    user: {
      id: String(user._id),
      tenantId: String(user.tenantId),
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive,
      forcePasswordChange: !!user.forcePasswordChange,
      createdAt: user.createdAt?.toISOString?.() ?? new Date().toISOString(),
    },
    tenant: { id: String(tenant._id), name: tenant.name, slug: tenant.slug },
  };
}

// Forgot-password: if the email belongs to an active hospital admin OR
// super-admin, send a reset OTP. We deliberately don't tell the caller
// which (or whether the email was found at all) — this avoids
// enumerating valid emails. From the API's perspective, the result is
// always "ok".
export async function startPasswordReset({ email }) {
  // User first (the common case), then SuperAdmin. createTenantWithAdmin
  // keeps emails disjoint across the two collections, so at most one match.
  const user = await User.findOne({ email, isActive: true }).select('_id').lean();
  if (user) {
    await sendOtp({ email, purpose: 'reset' });
    return;
  }
  const sa = await SuperAdmin.findOne({ email, isActive: true }).select('_id').lean();
  if (sa) {
    await sendOtp({ email, purpose: 'reset' });
    return;
  }
  logger.debug({ email }, 'forgot-password requested for non-existent email');
}

// Reset-password: verify the OTP and replace the password hash. Works
// for both hospital admins and super-admins. Returns a discriminated
// payload so the controller can mint the right kind of session and
// skip the tenant lookup for super-admins.
//
// Bumps tokenVersion so every existing token for the account is cut
// off — the device that just completed the reset gets fresh cookies
// from the controller.
export async function completePasswordReset({ email, otp, newPassword }) {
  await verifyOtp({ email, purpose: 'reset', otp });

  // User branch
  const user = await User.findOne({ email, isActive: true });
  if (user) {
    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    user.forcePasswordChange = false;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();

    const tenant = await Tenant.findById(user.tenantId).lean();
    if (!tenant || !tenant.isActive) {
      throw HttpError.forbidden('Hospital account is disabled');
    }

    void sendMail({
      to: email,
      subject: 'Your DestinofyAI password was changed',
      html: passwordChangedTemplate({
        name: user.name,
        when: new Date().toUTCString(),
      }),
    });

    return { kind: 'user', user: user.toObject(), tenant };
  }

  // SuperAdmin branch
  const sa = await SuperAdmin.findOne({ email, isActive: true });
  if (sa) {
    sa.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    sa.forcePasswordChange = false;
    sa.tokenVersion = (sa.tokenVersion ?? 0) + 1;
    await sa.save();

    void sendMail({
      to: email,
      subject: 'Your DestinofyAI password was changed',
      html: passwordChangedTemplate({
        name: sa.name,
        when: new Date().toUTCString(),
      }),
    });

    return { kind: 'super_admin', sa: sa.toObject() };
  }

  // OTP existed but the account is gone/deactivated. Don't leak details.
  throw HttpError.badRequest('Account no longer available');
}
