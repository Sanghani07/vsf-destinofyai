import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant, tenantIdOrThrow } from '../middleware/injectTenant.js';
import { publicNavigateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { HttpError } from '../utils/httpError.js';
import {
  createEventPhoto,
  deleteEventPhoto,
  discardFiles,
  getPublicEvent,
  listEventPhotos,
  matchEventPhotos,
  MIN_SELFIE_FRAMES,
} from '../services/eventPhotos/eventPhotoService.js';

const descriptorSchema = z.array(z.number().finite().min(-10).max(10)).length(128);
const unit = z.number().finite().min(0).max(1);

// Sent as a JSON string in the "meta" form field next to the photo file.
const photoMetaSchema = z.object({
  width: z.number().int().positive().max(100_000),
  height: z.number().int().positive().max(100_000),
  faces: z
    .array(
      z.object({
        descriptor: descriptorSchema,
        box: z.object({ x: unit, y: unit, width: unit, height: unit }),
      }),
    )
    .max(200),
});

const upload = multer({
  dest: 'public/uploads/tmp/',
  limits: { fileSize: 25 * 1024 * 1024, files: 2, fieldSize: 2 * 1024 * 1024 },
});

// ---- Admin: manage the event's photos ----------------------------------
export const eventPhotosRouter = Router();

eventPhotosRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

eventPhotosRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ photos: await listEventPhotos(tenantIdOrThrow(req)) });
  }),
);

eventPhotosRouter.post(
  '/',
  upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'thumb', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const file = req.files?.file?.[0];
    const thumb = req.files?.thumb?.[0];
    try {
      if (!file) throw HttpError.badRequest('No photo uploaded');
      let raw;
      try {
        raw = JSON.parse(req.body?.meta ?? '');
      } catch {
        throw HttpError.badRequest('Photo details are missing');
      }
      const meta = photoMetaSchema.parse(raw);
      const photo = await createEventPhoto(tenantIdOrThrow(req), req.auth?.userId, {
        file,
        thumb,
        meta,
      });
      res.status(201).json({ photo });
    } catch (err) {
      // Files that were moved into place no longer exist at the tmp path.
      await discardFiles([file, thumb]);
      throw err;
    }
  }),
);

eventPhotosRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await deleteEventPhoto(tenantIdOrThrow(req), req.params.id);
    res.status(204).end();
  }),
);

// ---- Public: visitors find their own photos with a selfie --------------
// No auth (visitors have no accounts); per-IP rate limit.
export const publicEventRouter = Router();

publicEventRouter.use(publicNavigateLimiter);

publicEventRouter.get(
  '/:slug',
  asyncHandler(async (req, res) => {
    res.json({ event: await getPublicEvent(req.params.slug) });
  }),
);

publicEventRouter.post(
  '/:slug/photo-match',
  asyncHandler(async (req, res) => {
    // Several frames of the same selfie; a single frame is not accepted.
    const { descriptors } = z
      .object({ descriptors: z.array(descriptorSchema).min(MIN_SELFIE_FRAMES).max(8) })
      .parse(req.body);
    res.json(await matchEventPhotos(req.params.slug, descriptors));
  }),
);
