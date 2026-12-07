import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant, tenantIdOrThrow } from '../middleware/injectTenant.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/httpError.js';
import { AwardStartup } from '../models/AwardStartup.js';
import { AwardVote } from '../models/AwardVote.js';

// Admin: the startups in the People's Choice startup award.
const text = (max) => z.string().trim().max(max).optional().default('');
const startupSchema = z.object({
  name: z.string().trim().min(1, 'Startup name is required').max(200),
  founders: text(300),
  department: text(200),
  institute: text(200),
  stage: text(100),
  usp: text(2000),
  achievements: text(2000),
  funding: text(200),
  revenue: text(200),
  links: text(1000),
  email: text(200),
  phone: text(40),
});

const toJson = (d) => ({
  id: String(d._id),
  name: d.name, founders: d.founders, department: d.department, institute: d.institute, stage: d.stage,
  usp: d.usp, achievements: d.achievements, funding: d.funding, revenue: d.revenue, links: d.links,
  email: d.email, phone: d.phone, order: d.order, createdAt: d.createdAt,
});

export const awardStartupsRouter = Router();
awardStartupsRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);
awardStartupsRouter.param('id', (_req, _res, next, id) => next(Types.ObjectId.isValid(id) ? undefined : HttpError.notFound('Startup not found')));

awardStartupsRouter.get('/', asyncHandler(async (req, res) => {
  const tenantId = tenantIdOrThrow(req);
  const list = await AwardStartup.find({ tenantId }).sort({ order: 1, createdAt: 1 }).lean();
  res.json({ startups: list.map(toJson) });
}));

// Live results: votes per startup (each vote names 3 startups) and voters.
awardStartupsRouter.get('/results', asyncHandler(async (req, res) => {
  const tenantId = new Types.ObjectId(String(tenantIdOrThrow(req)));
  const [voters, counts] = await Promise.all([
    AwardVote.countDocuments({ tenantId }),
    AwardVote.aggregate([
      { $match: { tenantId } },
      { $unwind: '$startupIds' },
      { $group: { _id: '$startupIds', votes: { $sum: 1 } } },
    ]),
  ]);
  res.json({ voters, votes: Object.fromEntries(counts.map((c) => [String(c._id), c.votes])) });
}));

awardStartupsRouter.post('/', asyncHandler(async (req, res) => {
  const tenantId = tenantIdOrThrow(req);
  const body = startupSchema.parse(req.body);
  const last = await AwardStartup.findOne({ tenantId }).sort({ order: -1 }).select('order').lean();
  const doc = await AwardStartup.create({ ...body, tenantId, order: (last?.order ?? 0) + 1 });
  res.status(201).json({ startup: toJson(doc) });
}));

// Several at once (a registration sheet). Same names are updated, not duplicated.
awardStartupsRouter.post('/import', asyncHandler(async (req, res) => {
  const tenantId = tenantIdOrThrow(req);
  const rows = z.array(startupSchema).min(1).max(500).parse(req.body?.startups);
  const last = await AwardStartup.findOne({ tenantId }).sort({ order: -1 }).select('order').lean();
  let order = last?.order ?? 0;
  let added = 0;
  let updated = 0;
  for (const row of rows) {
    const found = await AwardStartup.findOne({ tenantId, name: row.name });
    if (found) {
      Object.assign(found, row);
      await found.save();
      updated += 1;
    } else {
      order += 1;
      await AwardStartup.create({ ...row, tenantId, order });
      added += 1;
    }
  }
  res.json({ added, updated });
}));

awardStartupsRouter.patch('/:id', asyncHandler(async (req, res) => {
  const tenantId = tenantIdOrThrow(req);
  const body = startupSchema.parse(req.body);
  const doc = await AwardStartup.findOneAndUpdate({ _id: req.params.id, tenantId }, body, { new: true });
  if (!doc) throw HttpError.notFound('Startup not found');
  res.json({ startup: toJson(doc) });
}));

awardStartupsRouter.delete('/:id', asyncHandler(async (req, res) => {
  const tenantId = tenantIdOrThrow(req);
  const r = await AwardStartup.deleteOne({ _id: req.params.id, tenantId });
  if (!r.deletedCount) throw HttpError.notFound('Startup not found');
  res.status(204).end();
}));
