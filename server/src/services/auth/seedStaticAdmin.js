import bcrypt from '../../utils/password.js';
import { Tenant } from '../../models/Tenant.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { Venue } from '../../models/Venue.js';
import { createDemoHospital } from '../demo/demoHospital.js';
import {
  SNAPSHOT_PATH,
  exportTestHospital,
  restoreTestHospital,
} from '../demo/testHospitalSnapshot.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

const BCRYPT_ROUNDS = 12;
const TEST_TENANT_SLUG = 'destinofy-test-hospital';

// Fixed hospital-admin login for testing, configured by STATIC_ADMIN_EMAIL
// + STATIC_ADMIN_PASSWORD. Like SUPERADMIN_STATIC_PASSWORD, every boot puts
// the account back: created (with its own test hospital) if missing, then
// reset to the env password — active, unlocked, no forced change.
// tokenVersion is only bumped when the password actually changed.
export async function seedStaticAdmin() {
  const email = env.STATIC_ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.STATIC_ADMIN_PASSWORD;
  if (!email || !password) return;

  // /login dispatches by email across both collections, so they must not overlap.
  if (await SuperAdmin.exists({ email })) {
    logger.error({ email }, 'STATIC_ADMIN_EMAIL is already a super-admin — skipping');
    return;
  }

  let user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    const tenant =
      (await Tenant.findOne({ slug: TEST_TENANT_SLUG })) ??
      (await Tenant.create({ name: env.STATIC_ADMIN_HOSPITAL, slug: TEST_TENANT_SLUG }));
    user = await User.create({
      tenantId: tenant._id,
      email,
      passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
      name: env.STATIC_ADMIN_NAME,
      role: 'admin',
      isActive: true,
    });
    logger.info({ email, tenant: tenant.slug }, 'seeded static hospital admin');
  }

  const samePassword = await bcrypt.compare(password, user.passwordHash);
  const update = {
    role: 'admin',
    isActive: true,
    forcePasswordChange: false,
    failedLoginCount: 0,
    lockedUntil: null,
  };
  if (!samePassword) {
    update.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    update.tokenVersion = (user.tokenVersion ?? 0) + 1;
  }
  await User.updateOne({ _id: user._id }, { $set: update });
  // A suspended hospital would block sign-in, so keep it active too.
  await Tenant.updateOne({ _id: user.tenantId }, { $set: { isActive: true } });
  logger.info({ email, passwordReset: !samePassword }, 'static hospital admin enforced');

  await ensureTestHospitalData(user.tenantId);
}

// Refreshes the snapshot from the live DB — called on a timer and on
// shutdown so edits made since boot are saved too. No-op when disabled.
export async function saveTestHospitalSnapshot() {
  const email = env.STATIC_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || !env.STATIC_ADMIN_PASSWORD) return;
  const user = await User.findOne({ email }).select('tenantId').lean();
  if (user) await exportTestHospital(user.tenantId);
}

// Keeps the test hospital's map data alive across DB resets: with data,
// refresh the snapshot; without, restore it — or, with no snapshot yet,
// create the built-in demo hospital. Admin edits are never overwritten.
async function ensureTestHospitalData(tenantId) {
  if (await Venue.exists({ tenantId })) {
    const counts = await exportTestHospital(tenantId);
    logger.info({ file: SNAPSHOT_PATH, ...counts }, 'test hospital snapshot saved');
    return;
  }
  const restored = await restoreTestHospital(tenantId);
  if (restored) {
    logger.info({ file: SNAPSHOT_PATH, ...restored }, 'test hospital restored from snapshot');
    return;
  }
  const { venue, qrCodes } = await createDemoHospital(tenantId);
  const base = env.CLIENT_ORIGIN.replace(/\/$/, '');
  logger.info(
    { venue: venue.name, qr: qrCodes.map((q) => `${base}/s/${q.code}`) },
    'seeded demo hospital for static admin',
  );
}
