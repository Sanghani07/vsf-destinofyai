import { Router } from 'express';
import { z } from 'zod';
import { publicNavigateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/httpError.js';
import { Tenant } from '../models/Tenant.js';
import { AwardStartup } from '../models/AwardStartup.js';
import { AwardVote } from '../models/AwardVote.js';
import { requireVisitor } from '../services/visitors/visitorService.js';

// Visitors (no login): the People's Choice startups and voting.
//   GET  /api/public/events/:slug/award             startups (public fields only)
//   GET  /api/public/events/:slug/award/me    (signed in) has this visitor voted?
//   POST /api/public/events/:slug/award/vote  (signed in) { startupIds[1..3] }
// Each signed-in visitor picks 1, 2 or 3 startups (never more), once.

export const VOTE_PICKS = 3;

async function eventTenant(slug) {
  const tenant = await Tenant.findOne({ slug: String(slug).toLowerCase(), isActive: true }).select('_id name slug').lean();
  if (!tenant) throw HttpError.notFound('Event not found');
  return tenant;
}

// What visitors may see — never the contact details or money figures.
const publicStartup = (s) => ({
  id: String(s._id), name: s.name, usp: s.usp, founders: s.founders, department: s.department,
  institute: s.institute, stage: s.stage, achievements: s.achievements, links: s.links,
});


export const publicAwardRouter = Router();
publicAwardRouter.use(publicNavigateLimiter);

publicAwardRouter.get('/:slug/award', asyncHandler(async (req, res) => {
  const tenant = await eventTenant(req.params.slug);
  const list = await AwardStartup.find({ tenantId: tenant._id }).sort({ order: 1, createdAt: 1 }).lean();
  res.json({ picks: VOTE_PICKS, startups: list.map(publicStartup) });
}));

publicAwardRouter.get('/:slug/award/me', requireVisitor, asyncHandler(async (req, res) => {
  const vote = await AwardVote.findOne({ tenantId: req.eventTenant._id, visitorId: req.visitor._id }).select('startupIds').lean();
  res.json(vote ? { voted: true, startupIds: vote.startupIds.map(String) } : { voted: false });
}));

publicAwardRouter.post('/:slug/award/vote', requireVisitor, asyncHandler(async (req, res) => {
  const tenant = req.eventTenant;
  const body = z.object({ startupIds: z.array(z.string().regex(/^[a-f0-9]{24}$/i)).min(1).max(VOTE_PICKS) }).parse(req.body);
  const ids = [...new Set(body.startupIds)];
  if (ids.length < 1 || ids.length > VOTE_PICKS) throw HttpError.badRequest(`Please choose 1 to ${VOTE_PICKS} startups`);
  const found = await AwardStartup.countDocuments({ tenantId: tenant._id, _id: { $in: ids } });
  if (found !== ids.length) throw HttpError.badRequest('One of the chosen startups is no longer in the award');
  try {
    await AwardVote.create({ tenantId: tenant._id, startupIds: ids, visitorId: req.visitor._id, ip: req.ip });
  } catch (err) {
    if (err?.code === 11000) throw HttpError.conflict('You have already voted. Each person can vote only once.');
    throw err;
  }
  res.status(201).json({ voted: true, startupIds: ids });
}));
