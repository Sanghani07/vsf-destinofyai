import bcrypt from '../../utils/password.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

// Seeds a single super-admin from env vars when the collection is empty.
// Idempotent — safe to run on every boot.
export async function seedSuperAdmin() {
  if (!env.SUPERADMIN_EMAIL || !env.SUPERADMIN_PASSWORD) {
    logger.info('SUPERADMIN_EMAIL/PASSWORD not set, skipping seed');
    return;
  }

  const existing = await SuperAdmin.findOne({ email: env.SUPERADMIN_EMAIL }).select(
    '+passwordHash',
  );
  if (existing && env.SUPERADMIN_STATIC_PASSWORD) {
    await enforceStaticCredentials(existing);
    return;
  }
  if (existing) {
    logger.debug('super admin already exists, skip seed');
    return;
  }

  // If no primary super-admin exists yet (first boot, or the original
  // was removed from the DB), seed this one as primary — they get the
  // "remove other super-admins" privilege.
  const hasPrimary = Boolean(await SuperAdmin.exists({ isPrimary: true }));

  const passwordHash = await bcrypt.hash(env.SUPERADMIN_PASSWORD, 12);
  await SuperAdmin.create({
    email: env.SUPERADMIN_EMAIL,
    passwordHash,
    name: env.SUPERADMIN_NAME,
    isActive: true,
    // Delivery password — the operator MUST rotate it on first login,
    // unless it's the configured static password.
    forcePasswordChange: !env.SUPERADMIN_STATIC_PASSWORD,
    isPrimary: env.SUPERADMIN_STATIC_PASSWORD || !hasPrimary,
  });
  logger.info(
    { email: env.SUPERADMIN_EMAIL, primary: env.SUPERADMIN_STATIC_PASSWORD || !hasPrimary },
    env.SUPERADMIN_STATIC_PASSWORD
      ? 'seeded super admin (static password)'
      : 'seeded super admin (force password change)',
  );
}

// SUPERADMIN_STATIC_PASSWORD: put the account back to the env password and
// make sure nothing (deactivation, lockout, forced change) blocks sign-in.
// tokenVersion is only bumped when the password actually changed, so a
// plain restart doesn't sign the operator out.
async function enforceStaticCredentials(sa) {
  const samePassword = await bcrypt.compare(env.SUPERADMIN_PASSWORD, sa.passwordHash);
  const update = {
    isActive: true,
    isPrimary: true,
    forcePasswordChange: false,
    failedLoginCount: 0,
    lockedUntil: null,
  };
  if (!samePassword) {
    update.passwordHash = await bcrypt.hash(env.SUPERADMIN_PASSWORD, 12);
    update.tokenVersion = (sa.tokenVersion ?? 0) + 1;
  }
  await SuperAdmin.updateOne({ _id: sa._id }, { $set: update });
  logger.info(
    { email: env.SUPERADMIN_EMAIL, passwordReset: !samePassword },
    'super admin static credentials enforced',
  );
}
