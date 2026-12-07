import { Router } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { verifyLocalUpload } from '../config/cloudinary.js';
import {
  floorPlanGraphSaveSchema,
  floorPlanRegisterSchema,
  updateFloorPlanMetaSchema,
  uploadSignatureRequestSchema,
} from '@destinofy/shared';
import { blockIfForcedPasswordChange, requireAdmin, requireAuth } from '../middleware/auth.js';
import { injectTenant } from '../middleware/injectTenant.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { z } from 'zod';
import { createFloorPlanFromMapLink, MAP_STYLES } from '../services/floorPlan/mapLinkService.js';
import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  getFloorPlanGraphHandler,
  getFloorPlanHandler,
  importGraphHandler,
  listFloorPlansHandler,
  registerFloorPlanHandler,
  saveFloorPlanGraphHandler,
  updateFloorPlanMetaHandler,
  uploadSignatureHandler,
} from '../controllers/floorPlanController.js';

export const floorPlansRouter = Router();

// Local storage fallback when Cloudinary isn't configured. Requires the
// signed ticket from an upload-signature endpoint; the id format is fixed
// server-side, so it can't name a path anywhere else.
const LOCAL_UPLOAD_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf']);
const PUBLIC_ID_RE = /^\d{10,16}_[0-9a-f]{12}$/;
const upload = multer({
  dest: 'public/uploads/tmp/',
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
});

floorPlansRouter.post('/local-upload', upload.single('file'), (req, res) => {
  const discard = () => {
    if (req.file) fs.rm(req.file.path, { force: true }, () => undefined);
  };
  if (!req.file) {
    return res.status(400).json({ error: { message: 'No file uploaded' } });
  }
  const { public_id: publicId, timestamp, signature } = req.body ?? {};
  if (!PUBLIC_ID_RE.test(String(publicId)) || !verifyLocalUpload(publicId, timestamp, signature)) {
    discard();
    return res
      .status(401)
      .json({ error: { code: 'UNAUTHORIZED', message: 'Invalid or expired upload ticket' } });
  }
  const ext = path.extname(req.file.originalname).toLowerCase();
  if (!LOCAL_UPLOAD_EXTS.has(ext)) {
    discard();
    return res.status(400).json({ error: { message: 'Only PNG, JPG, WEBP, GIF or PDF files are allowed' } });
  }
  const newFilename = `${publicId}${ext}`;
  const targetDir = path.join(process.cwd(), 'public/uploads');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const targetPath = path.join(targetDir, newFilename);
  fs.renameSync(req.file.path, targetPath);
  res.json({
    public_id: newFilename,
    secure_url: `${env.PUBLIC_URL}/uploads/${newFilename}`,
    bytes: req.file.size,
    format: ext.replace('.', ''),
  });
});

floorPlansRouter.use(requireAuth, blockIfForcedPasswordChange, requireAdmin, injectTenant);

floorPlansRouter.post(
  '/upload-signature',
  validate(uploadSignatureRequestSchema),
  asyncHandler(uploadSignatureHandler),
);

// Floor plan from a Google Maps link (see services/floorPlan/mapLinkService.js).
const mapLinkSchema = z.object({
  floorId: z.string().min(1).max(64),
  link: z.string().trim().min(3).max(2000),
  areaMeters: z.number().min(100).max(3000).optional(),
  style: z.enum(Object.keys(MAP_STYLES)).default('drawn'),
  // Also create named places, walking paths and QR codes (empty floors only).
  autoBuild: z.boolean().default(false),
});
floorPlansRouter.post(
  '/from-map-link',
  validate(mapLinkSchema),
  asyncHandler(async (req, res) => {
    const { floorPlan, auto } = await createFloorPlanFromMapLink(tenantIdOrThrow(req), req.body);
    recordAudit(req, 'floorPlan.fromMapLink', floorPlan.id, { fileName: floorPlan.fileName, auto });
    res.status(201).json({ floorPlan, auto });
  }),
);

floorPlansRouter.get('/by-floor/:floorId', asyncHandler(listFloorPlansHandler));
floorPlansRouter.post(
  '/by-floor/:floorId',
  validate(floorPlanRegisterSchema),
  asyncHandler(registerFloorPlanHandler),
);

floorPlansRouter.get('/:id', asyncHandler(getFloorPlanHandler));
floorPlansRouter.patch(
  '/:id',
  validate(updateFloorPlanMetaSchema),
  asyncHandler(updateFloorPlanMetaHandler),
);
floorPlansRouter.get('/:id/graph', asyncHandler(getFloorPlanGraphHandler));
floorPlansRouter.patch(
  '/:id/graph',
  validate(floorPlanGraphSaveSchema),
  asyncHandler(saveFloorPlanGraphHandler),
);
floorPlansRouter.post('/:id/import-graph', asyncHandler(importGraphHandler));
