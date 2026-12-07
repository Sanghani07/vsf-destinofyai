import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import bcrypt from '../../utils/password.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { User } from '../../models/User.js';
import { HttpError } from '../../utils/httpError.js';

const BCRYPT_ROUNDS = 12;

// Crypto-grade 16-char temp password with at least one upper/lower/digit.
// Ambiguous chars (0/O, 1/l/I) excluded so it's readable in the UI.
function generateTempPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digit = '23456789';
  const all = upper + lower + digit;
  const buf = randomBytes(16);
  const pick = (alphabet, byte) => alphabet[byte % alphabet.length];
  const required = [pick(upper, buf[0]), pick(lower, buf[1]), pick(digit, buf[2])];
  const rest = [];
  for (let i = 3; i < 16; i += 1) rest.push(pick(all, buf[i]));
  const chars = [...required, ...rest];
  const shuffleBytes = randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffleBytes[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export async function listSuperAdmins() {
  const docs = await SuperAdmin.find().sort({ isPrimary: -1, createdAt: 1 }).lean();
  return docs.map((s) => ({
    id: String(s._id),
    email: s.email,
    name: s.name,
    isPrimary: !!s.isPrimary,
    isActive: !!s.isActive,
    forcePasswordChange: !!s.forcePasswordChange,
    lastLoginAt: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
    createdAt: s.createdAt.toISOString(),
  }));
}

// Onboard another super-admin from the operator console. Generates a
// temp password (returned ONCE in the response) and forces rotation on
// first sign-in. Always non-primary — primary status is reserved for
// the env-seeded super-admin.
export async function createSuperAdmin({ email, name }) {
  // Disjoint email check: must not collide with a hospital admin OR
  // another super-admin. Keeps /login dispatch unambiguous.
  const [saClash, userClash] = await Promise.all([
    SuperAdmin.findOne({ email }).select('_id').lean(),
    User.findOne({ email }).select('_id').lean(),
  ]);
  if (saClash || userClash) {
    throw HttpError.conflict('An account with this email already exists');
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);

  const sa = await SuperAdmin.create({
    email,
    name,
    passwordHash,
    isActive: true,
    forcePasswordChange: true,
    isPrimary: false,
  });

  return {
    admin: {
      id: String(sa._id),
      email: sa.email,
      name: sa.name,
      isPrimary: false,
      isActive: true,
    },
    tempPassword,
  };
}

// Soft-deletes a non-primary super-admin. The primary super-admin cannot
// be removed (DB-only operation), and an SA cannot remove themselves.
// Authorisation (only the primary can call this) is enforced upstream
// by the `requirePrimarySuperAdmin` middleware.
export async function deleteSuperAdmin({ targetId, actorId }) {
  if (!Types.ObjectId.isValid(targetId)) {
    throw HttpError.badRequest('Invalid super-admin id');
  }
  if (String(targetId) === String(actorId)) {
    throw HttpError.badRequest("You can't remove your own account");
  }
  const sa = await SuperAdmin.findById(targetId).select('_id isPrimary').lean();
  if (!sa) throw HttpError.notFound('Super-admin not found');
  if (sa.isPrimary) {
    throw HttpError.forbidden('The primary super-admin cannot be removed');
  }
  await SuperAdmin.softDeleteById(targetId, actorId);
}
