import { HttpError } from '../../utils/httpError.js';

// 5 wrong passwords inside one window locks the account for 15 minutes.
// Threshold is conservative on purpose — most real users mistype once or
// twice, never five times. Anything beyond that is almost certainly a bot.
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

// Throws HttpError.locked(...) if the document is currently inside a
// lockout window. Caller passes a plain object or a Mongoose doc.
export function assertNotLocked(doc) {
  if (doc?.lockedUntil && doc.lockedUntil.getTime?.() > Date.now()) {
    const minutesLeft = Math.max(
      1,
      Math.ceil((doc.lockedUntil.getTime() - Date.now()) / 60_000),
    );
    throw HttpError.locked(
      `Too many failed attempts. Try again in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}.`,
    );
  }
}

// Records a failed password attempt. When the count crosses the threshold
// the account is locked for LOCKOUT_MS. The Mongo `Model` arg keeps this
// helper reusable across User and SuperAdmin.
export async function recordFailedLogin(Model, id) {
  const now = new Date();
  const doc = await Model.findById(id).select('+failedLoginCount +lockedUntil');
  if (!doc) return;

  // If a previous lock has already expired, treat this as a fresh streak.
  const inFreshStreak =
    !doc.lockedUntil || doc.lockedUntil.getTime() <= now.getTime();
  const nextCount = inFreshStreak ? (doc.failedLoginCount ?? 0) + 1 : doc.failedLoginCount + 1;

  const update = { failedLoginCount: nextCount };
  if (nextCount >= MAX_FAILED_ATTEMPTS) {
    update.lockedUntil = new Date(now.getTime() + LOCKOUT_MS);
    update.failedLoginCount = 0; // reset counter so the next failure after the lock starts fresh
  }
  await Model.updateOne({ _id: id }, { $set: update });
}

// Wipes the counters on a successful sign-in.
export async function resetLoginAttempts(Model, id) {
  await Model.updateOne(
    { _id: id },
    { $set: { failedLoginCount: 0, lockedUntil: null } },
  );
}

export const lockoutConfig = { MAX_FAILED_ATTEMPTS, LOCKOUT_MS };
