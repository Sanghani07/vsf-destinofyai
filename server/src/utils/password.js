import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

// Drop-in replacement for bcryptjs' hash/compare.
//
// bcrypt only reads the first 72 bytes of its input, but our schemas allow
// passwords up to 128 chars — so two long passwords sharing a 72-byte
// prefix would hash the same. Inputs longer than 72 bytes are therefore
// SHA-256 pre-hashed (base64, 44 chars) before bcrypt sees them.
const BCRYPT_MAX_BYTES = 72;

function isLong(password) {
  return Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES;
}

function prehash(password) {
  return crypto.createHash('sha256').update(password, 'utf8').digest('base64');
}

export async function hash(password, rounds) {
  return bcrypt.hash(isLong(password) ? prehash(password) : password, rounds);
}

export async function compare(password, passwordHash) {
  if (!isLong(password)) return bcrypt.compare(password, passwordHash);
  if (await bcrypt.compare(prehash(password), passwordHash)) return true;
  // Legacy: long passwords set before pre-hashing existed were stored as a
  // bcrypt of the raw (truncated) input. Keep those accounts working.
  return bcrypt.compare(password, passwordHash);
}

export default { hash, compare };
