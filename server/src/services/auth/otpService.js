import { randomInt } from 'node:crypto';
import { OtpRequest } from '../../models/OtpRequest.js';
import { User } from '../../models/User.js';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { sendMail } from '../../config/mail.js';
import { passwordResetOtpTemplate } from '../../mail/templates/passwordResetOtp.js';
import { loginOtpTemplate } from '../../mail/templates/loginOtp.js';
import { HttpError } from '../../utils/httpError.js';

// OTPs live 5 min, max 5 attempts, max 3 sends per email per 15 min.
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const SEND_WINDOW_MS = 15 * 60 * 1000;
const SEND_WINDOW_MAX = 3;

function generateOtp() {
  // 6-digit, zero-padded. randomInt is crypto-grade (not Math.random).
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

// Generates an OTP, persists it (replacing any previous unconsumed OTP
// for the same email+purpose), and emails it. Returns nothing — the OTP
// never leaves the server in an HTTP response, only via email.
export async function sendOtp({ email, purpose }) {
  const now = new Date();
  const windowStart = new Date(now.getTime() - SEND_WINDOW_MS);

  // We keep at most one row per (email, purpose). Send-rate-limit state
  // lives on that row so replacing the OTP doesn't reset the counter.
  const existing = await OtpRequest.findOne({ email, purpose });
  const sameWindow = existing && existing.firstSentAt > windowStart;

  if (sameWindow && existing.sendCount >= SEND_WINDOW_MAX) {
    throw HttpError.tooMany(
      `Too many code requests. Please wait a few minutes and try again.`,
    );
  }

  const otp = generateOtp();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  if (existing) {
    existing.otp = otp;
    existing.attempts = 0;
    existing.expiresAt = expiresAt;
    if (sameWindow) {
      existing.sendCount += 1;
    } else {
      existing.firstSentAt = now;
      existing.sendCount = 1;
    }
    await existing.save();
  } else {
    await OtpRequest.create({
      email,
      purpose,
      otp,
      attempts: 0,
      expiresAt,
      firstSentAt: now,
      sendCount: 1,
    });
  }

  // Personalisation: prefer the user record, fall back to super-admin if
  // the email belongs to ops.
  let recipientName;
  const user = await User.findOne({ email }).select('name').lean();
  if (user) recipientName = user.name;
  if (!recipientName) {
    const sa = await SuperAdmin.findOne({ email }).select('name').lean();
    recipientName = sa?.name;
  }

  const subject =
    purpose === 'login'
      ? 'Your DestinofyAI sign-in code'
      : 'Reset your DestinofyAI password';
  const html =
    purpose === 'login'
      ? loginOtpTemplate({ otp, name: recipientName })
      : passwordResetOtpTemplate({ otp, name: recipientName });

  // Fire-and-forget the SMTP send. The OTP row is already persisted so
  // the caller can return immediately — Gmail SMTP can take 10-15s over
  // a residential connection, and we don't want to block the login
  // response on it. `sendMail` already catches and logs its own errors.
  void sendMail({ to: email, subject, html });
}

// Verifies a submitted OTP for email+purpose. On success, deletes the OTP
// (one-shot). On failure, increments attempts; after MAX_ATTEMPTS the OTP
// is deleted so the user must request a new one.
export async function verifyOtp({ email, purpose, otp }) {
  const record = await OtpRequest.findOne({ email, purpose })
    .sort({ createdAt: -1 })
    .exec();
  if (!record) {
    throw HttpError.badRequest('No active code — please request a new one.');
  }
  if (record.expiresAt.getTime() < Date.now()) {
    await OtpRequest.deleteOne({ _id: record._id });
    throw HttpError.badRequest('Code expired — please request a new one.');
  }
  if (record.attempts >= MAX_ATTEMPTS) {
    await OtpRequest.deleteOne({ _id: record._id });
    throw HttpError.badRequest('Too many wrong attempts — please request a new code.');
  }

  if (record.otp !== otp) {
    record.attempts += 1;
    await record.save();
    throw HttpError.badRequest('Incorrect code.');
  }

  // One-shot: delete on success.
  await OtpRequest.deleteOne({ _id: record._id });
}
