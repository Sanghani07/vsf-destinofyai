import { Router } from 'express';
import { navigateRequestSchema } from '@destinofy/shared';
import { publicNavigateLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sendMail } from '../config/mail.js';
import { env } from '../config/env.js';
import {
  destinationsHandler,
  floorGraphHandler,
  floorVectorMapHandler,
  floorWorldHandler,
  navigateHandler,
  publicVenueHandler,
  resolveQrHandler,
  venueWorldHandler,
} from '../controllers/publicNavigationController.js';

// Patient-facing endpoints. NO auth (patients have no accounts).
// Per-IP rate limit guards against abuse and accidental loops.
export const publicNavigationRouter = Router();

publicNavigationRouter.use(publicNavigateLimiter);

publicNavigationRouter.get('/qr/:code', asyncHandler(resolveQrHandler));
publicNavigationRouter.get('/venues/:venueId', asyncHandler(publicVenueHandler));
publicNavigationRouter.get('/venues/:venueId/world', asyncHandler(venueWorldHandler));
publicNavigationRouter.get('/venues/:venueId/floors/:floorId/world', asyncHandler(floorWorldHandler));
publicNavigationRouter.get(
  '/venues/:venueId/destinations',
  asyncHandler(destinationsHandler),
);
publicNavigationRouter.post(
  '/navigate',
  validate(navigateRequestSchema),
  asyncHandler(navigateHandler),
);
publicNavigationRouter.get(
  '/venues/:venueId/floors/:floorId/graph',
  asyncHandler(floorGraphHandler),
);
publicNavigationRouter.get(
  '/venues/:venueId/floors/:floorId/vector-map',
  asyncHandler(floorVectorMapHandler),
);

// User input goes into an HTML email: escape it so the form can't be used to
// send links or markup (phishing) from our mail account.
const escapeHtml = (v) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const field = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

publicNavigationRouter.post('/contact', asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const name = field(body.name, 120);
  const email = field(body.email, 200);
  const phone = field(body.phone, 40);
  const message = field(body.message, 5000);
  if (!name || !email || !message) {
    return res.status(400).json({ message: 'Name, email and message are required.' });
  }
  const to = env.CONTACT_EMAIL?.trim() || env.SUPERADMIN_EMAIL?.trim() || 'destinofyai@gmail.com';
  await sendMail({
    to,
    subject: `New enquiry from ${name.replace(/[\r\n]+/g, ' ')} — DestinofyAI`,
    html: `
      <h2 style="color:#0f172a">New Contact Form Submission</h2>
      <p><strong>Name:</strong> ${escapeHtml(name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      ${phone ? `<p><strong>Phone:</strong> ${escapeHtml(phone)}</p>` : ''}
      <p><strong>Message:</strong></p>
      <p style="white-space:pre-wrap">${escapeHtml(message)}</p>
    `,
  });
  res.json({ ok: true });
}));
