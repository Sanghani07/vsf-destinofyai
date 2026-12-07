import bcrypt from '../../utils/password.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { HttpError } from '../../utils/httpError.js';

const BCRYPT_ROUNDS = 12;

// Verifies the current password, then hashes + persists the new one.
// Works for both regular users and super admins (same logic, different model).
export async function changePassword({ userId, kind, currentPassword, newPassword }) {
  const Model = kind === 'super_admin' ? SuperAdmin : User;
  const account = await Model.findById(userId).select('+passwordHash');
  if (!account) throw HttpError.unauthorized('Account not found');

  const ok = await bcrypt.compare(currentPassword, account.passwordHash);
  if (!ok) throw HttpError.unauthorized('Current password is incorrect');

  if (currentPassword === newPassword) {
    throw HttpError.badRequest('New password must differ from the current one');
  }

  account.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  // Clear the must-rotate flag if it was set — the user now owns their password.
  account.forcePasswordChange = false;
  // Bump tokenVersion so every OTHER session (other devices) is invalidated.
  // The caller re-issues fresh cookies for the current session.
  account.tokenVersion = (account.tokenVersion ?? 0) + 1;
  await account.save();

  return { tokenVersion: account.tokenVersion };
}
