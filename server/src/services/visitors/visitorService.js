// Visitor sign-in for the festival website: details → a 6-digit code by
// SMS to their mobile → verified visitor with a long-lived visitor token and a unique ID
// (shown as a QR code). Visitor tokens use their own signing key, so they can
// never be used as an admin login.

import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { sendOtpSms, smsConfigured } from '../../config/sms.js';
import { Tenant } from '../../models/Tenant.js';
import { Visitor } from '../../models/Visitor.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';

const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const RESEND_AFTER_SEC = 30;
const MAX_SMS_PER_HOUR = 5;
const TOKEN_TTL = '30d';
const VISITOR_SECRET = `${env.JWT_ACCESS_SECRET}:visitor`;

export async function eventTenant(slug) {
  const tenant = await Tenant.findOne({ slug: String(slug).toLowerCase(), isActive: true }).select('_id name slug').lean();
  if (!tenant) throw HttpError.notFound('Event not found');
  return tenant;
}

/** Indian mobile: last 10 digits, starting 6–9. */
export function normalisePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(-10);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

const hashOtp = (visitorId, otp) => crypto.createHmac('sha256', VISITOR_SECRET).update(`${visitorId}:${otp}`).digest('hex');
const maskPhone = (p) => `******${p.slice(-4)}`;

/** Short readable unique ID, e.g. VSF-7K3Q9P2M (no 0/O/1/I). */
async function newCode(prefix) {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    const code = `${prefix}-${Array.from(crypto.randomBytes(8), (b) => alphabet[b % alphabet.length]).join('')}`;
    if (!(await Visitor.exists({ code }))) return code;
  }
}

export const publicVisitor = (v) => ({
  id: String(v._id), name: v.name, institute: v.institute ?? '', phone: v.phone ?? '', email: v.email, code: v.code,
  verifiedAt: v.verifiedAt, phoneVerified: Boolean(v.phoneVerified), authProvider: v.authProvider ?? 'phone',
});

/**
 * One person = one mobile number + one email. A returning visitor must use the
 * same pair they registered with; a number or email already registered with a
 * different partner is refused (an unfinished sign-up never blocks anyone).
 */
async function checkSameAccount(tenant, byPhone, phone, email) {
  if (byPhone?.verifiedAt && byPhone.email !== email) {
    throw HttpError.conflict('This mobile number is already registered with a different email. Please use the same email you registered with.');
  }
  const byEmail = await Visitor.findOne({ tenantId: tenant._id, email, phone: { $ne: phone } });
  if (!byEmail) return;
  if (byEmail.verifiedAt) {
    throw HttpError.conflict('This email is already registered with a different mobile number. Please use the same mobile number you registered with.');
  }
  await byEmail.deleteOne(); // abandoned, never-finished sign-up
}

/** Whether sign-in uses an SMS code (only when an SMS service is set up). */
export const otpEnabled = () => smsConfigured();

const signToken = (v, tenant) =>
  jwt.sign({ sub: String(v._id), tid: String(tenant._id), kind: 'visitor' }, VISITOR_SECRET, { expiresIn: TOKEN_TTL });

export async function requestOtp(slug, input) {
  if (googleEnabled()) throw HttpError.forbidden('Please sign in with Google.');
  const tenant = await eventTenant(slug);
  const phone = normalisePhone(input.phone);
  if (!phone) throw HttpError.badRequest('Please enter a valid 10-digit mobile number');

  const email = String(input.email ?? '').trim().toLowerCase();
  let v = await Visitor.findOne({ tenantId: tenant._id, phone });
  if (input.mode === 'login') {
    // Log in: only an existing, registered visitor with this exact mobile + email.
    if (!v?.verifiedAt || v.email !== email) {
      throw HttpError.notFound('No account found with this mobile number and email. Please sign up first.');
    }
    input = { ...input, name: v.name, institute: v.institute };
  } else if (input.mode === 'signup' && v?.verifiedAt) {
    throw HttpError.conflict('This mobile number is already registered. Please log in instead.');
  }
  await checkSameAccount(tenant, v, phone, email);

  // No SMS service yet: sign in straight away with the details (the number
  // is not verified). Adding an SMS key turns the code step on by itself.
  if (!otpEnabled()) {
    if (!v) {
      const prefix = tenant.slug.split('-').map((w) => w[0] ?? '').join('').toUpperCase().slice(0, 4) || 'VIS';
      v = new Visitor({ tenantId: tenant._id, phone, code: await newCode(prefix) });
    }
    v.name = input.name.trim();
    v.institute = input.institute.trim();
    v.email = email;
    v.verifiedAt ??= new Date();
    await v.save();
    return { sent: false, signedIn: true, token: signToken(v, tenant), visitor: publicVisitor(v) };
  }

  if (v?.otpSentAt && Date.now() - v.otpSentAt.getTime() < RESEND_AFTER_SEC * 1000) {
    const wait = Math.ceil(RESEND_AFTER_SEC - (Date.now() - v.otpSentAt.getTime()) / 1000);
    throw HttpError.tooMany(`Please wait ${wait} s before asking for a new code`);
  }
  if (!v) {
    // "vadodara-startup-festival" → VSF
    const prefix = tenant.slug.split('-').map((w) => w[0] ?? '').join('').toUpperCase().slice(0, 4) || 'VIS';
    v = new Visitor({ tenantId: tenant._id, phone, code: await newCode(prefix) });
  }
  // Each SMS costs money: at most MAX_SMS_PER_HOUR codes per number per hour.
  if (!v.otpWindowStart || Date.now() - v.otpWindowStart.getTime() > 60 * 60 * 1000) {
    v.otpWindowStart = new Date();
    v.otpSendCount = 0;
  }
  if (v.otpSendCount >= MAX_SMS_PER_HOUR) throw HttpError.tooMany('Too many codes for this number. Please try again in an hour.');

  v.name = input.name.trim();
  v.institute = input.institute.trim();
  v.email = email;

  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  v.otpHash = hashOtp(v._id, otp);
  v.otpExpiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000);
  v.otpAttempts = 0;
  v.otpSentAt = new Date();
  v.otpSendCount += 1;
  await v.save();

  const sent = await sendOtpSms(phone, otp, tenant.name);
  // Development only: the code is also printed in the server log (logs/app.log).
  if (env.NODE_ENV !== 'production') logger.info({ phone: maskPhone(phone), otp }, 'visitor sign-in code (dev log)');
  if (!sent) {
    v.otpSentAt = null; // let them ask again straight away
    await v.save();
    throw HttpError.server("We couldn't send the SMS right now. Please try again in a minute.");
  }
  return { sent: true, phone: maskPhone(phone), expiresInMin: OTP_TTL_MIN };
}

export async function verifyOtp(slug, input) {
  const tenant = await eventTenant(slug);
  const phone = normalisePhone(input.phone);
  if (!phone) throw HttpError.badRequest('Please enter a valid 10-digit mobile number');
  const v = await Visitor.findOne({ tenantId: tenant._id, phone });
  if (!v || !v.otpHash) throw HttpError.badRequest('Ask for a new code first');
  if (!v.otpExpiresAt || v.otpExpiresAt.getTime() < Date.now()) throw HttpError.badRequest('This code has expired. Ask for a new one.');
  if (v.otpAttempts >= OTP_MAX_ATTEMPTS) throw HttpError.badRequest('Too many wrong tries. Ask for a new code.');
  const ok = crypto.timingSafeEqual(Buffer.from(v.otpHash), Buffer.from(hashOtp(v._id, String(input.otp).trim())));
  if (!ok) {
    v.otpAttempts += 1;
    await v.save();
    const left = OTP_MAX_ATTEMPTS - v.otpAttempts;
    throw HttpError.badRequest(left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.');
  }
  v.otpHash = null;
  v.otpExpiresAt = null;
  v.otpAttempts = 0;
  v.verifiedAt ??= new Date();
  v.phoneVerified = true;
  await v.save();
  return { token: signToken(v, tenant), visitor: publicVisitor(v) };
}

/** Express middleware: a signed-in visitor of this event (Bearer visitor token). */
export async function requireVisitor(req, _res, next) {
  try {
    const header = req.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw HttpError.unauthorized('Please sign in first');
    let payload;
    try {
      payload = jwt.verify(token, VISITOR_SECRET);
    } catch {
      throw HttpError.unauthorized('Your sign-in has expired. Please sign in again.');
    }
    if (payload.kind !== 'visitor') throw HttpError.unauthorized('Please sign in first');
    const tenant = await eventTenant(req.params.slug);
    if (payload.tid !== String(tenant._id)) throw HttpError.unauthorized('Please sign in first');
    const v = await Visitor.findOne({ _id: payload.sub, tenantId: tenant._id, verifiedAt: { $ne: null } });
    if (!v) throw HttpError.unauthorized('Please sign in again');
    req.visitor = v;
    req.eventTenant = tenant;
    next();
  } catch (err) {
    next(err);
  }
}

// ── Google sign-in ──────────────────────────────────────────────────────────
// The browser gets a Google access token (Google's own sign-in popup); the
// server checks it with Google — issued for our client ID, verified email —
// and signs the visitor in by that email. "Parul" accepts only accounts on
// PARUL_EMAIL_DOMAIN. Visitor tokens still use their own key: no admin access.

/** Whether the visitor website uses Google sign-in (a client ID is set). */
export const googleEnabled = () => Boolean(env.GOOGLE_CLIENT_ID);

async function googleProfile(accessToken) {
  const info = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!info || (info.aud !== env.GOOGLE_CLIENT_ID && info.azp !== env.GOOGLE_CLIENT_ID)) {
    throw HttpError.unauthorized('Google sign-in failed. Please try again.');
  }
  const me = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  if (!me?.email || me.email_verified === false) throw HttpError.unauthorized('Your Google account has no verified email.');
  return { sub: String(me.sub), email: String(me.email).toLowerCase(), name: String(me.name || me.email.split('@')[0]).slice(0, 120), hd: me.hd };
}

export async function googleSignIn(slug, { accessToken, parul }) {
  if (!googleEnabled()) throw HttpError.badRequest('Google sign-in is not set up yet');
  const tenant = await eventTenant(slug);
  const g = await googleProfile(accessToken);
  const domain = env.PARUL_EMAIL_DOMAIN.toLowerCase();
  const isParul = g.email.endsWith(`@${domain}`);
  if (parul && !isParul) {
    throw HttpError.forbidden(`Please choose your Parul University account (an email ending in @${domain}).`);
  }
  let v = await Visitor.findOne({ tenantId: tenant._id, email: g.email });
  if (!v) {
    const prefix = tenant.slug.split('-').map((w) => w[0] ?? '').join('').toUpperCase().slice(0, 4) || 'VIS';
    v = new Visitor({ tenantId: tenant._id, email: g.email, name: g.name, institute: isParul ? 'Parul University' : '', code: await newCode(prefix) });
  }
  if (!v.name) v.name = g.name;
  if (isParul && !v.institute) v.institute = 'Parul University';
  v.authProvider = isParul ? 'parul' : 'google';
  v.googleSub = g.sub;
  v.verifiedAt ??= new Date();
  await v.save();
  return { token: signToken(v, tenant), visitor: publicVisitor(v) };
}

/** One-time: the mobile-number index became partial (Google sign-ins have no mobile). */
export async function ensureVisitorIndexes() {
  const indexes = await Visitor.collection.indexes().catch(() => []);
  const old = indexes.find((i) => i.name === 'tenantId_1_phone_1' && !i.partialFilterExpression);
  if (old) await Visitor.collection.dropIndex(old.name);
  await Visitor.createIndexes();
}
