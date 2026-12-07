import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { EventPhoto } from '../../models/EventPhoto.js';
import { Tenant } from '../../models/Tenant.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';

const UPLOADS_DIR = path.join(process.cwd(), 'public/uploads');
const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

// ---- Who counts as "the same person" -----------------------------------
// Distance between two face signatures: 0 = identical, larger = less alike.
// Showing a visitor someone else's photos is the failure that matters here,
// so the rule is deliberately strict and a doubtful face is NOT shown:
//
//   1. the selfie's averaged signature must be within MATCH_MAX of the face, and
//   2. every single selfie frame must be within FRAME_MAX of it (one lucky
//      frame can't carry a match on its own).
//
// Measured on this project's real searches: the visitor's own photos came out
// at 0.31–0.43, other people's faces at 0.55 and above. The model's textbook
// cut-off of 0.6 let those other faces through.
export const MATCH_MAX = 0.45;
export const FRAME_MAX = 0.5;
export const MIN_SELFIE_FRAMES = 3;
// Logged only, to see how many faces fell just outside the rule.
const NEAR_MISS_MAX = 0.6;

const publicUrl = (rel) => (rel ? `${env.PUBLIC_URL}/uploads/${rel}` : undefined);

function toDto(doc) {
  return {
    id: String(doc._id),
    url: publicUrl(doc.filePath),
    thumbUrl: publicUrl(doc.thumbPath ?? doc.filePath),
    originalName: doc.originalName,
    bytes: doc.bytes,
    width: doc.width,
    height: doc.height,
    createdAt: doc.createdAt?.toISOString?.() ?? doc.createdAt,
  };
}

async function moveInto(tmpFile, relDir, ext) {
  const name = `${Date.now()}_${randomBytes(8).toString('hex')}${ext}`;
  await fs.mkdir(path.join(UPLOADS_DIR, relDir), { recursive: true });
  await fs.rename(tmpFile.path, path.join(UPLOADS_DIR, relDir, name));
  return `${relDir}/${name}`;
}

export async function discardFiles(files) {
  await Promise.all(
    files.filter(Boolean).map((f) => fs.rm(f.path, { force: true }).catch(() => undefined)),
  );
}

async function removeStored(rel) {
  if (!rel) return;
  const abs = path.resolve(UPLOADS_DIR, rel);
  // Never follow a stored path out of the uploads folder.
  if (!abs.startsWith(UPLOADS_DIR + path.sep)) return;
  await fs.rm(abs, { force: true }).catch(() => undefined);
}

export async function listEventPhotos(tenantId) {
  const docs = await EventPhoto.find({ tenantId }).sort({ createdAt: -1 }).lean();
  return docs.map((d) => ({ ...toDto(d), faceCount: d.faces?.length ?? 0 }));
}

export async function createEventPhoto(tenantId, userId, { file, thumb, meta }) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!PHOTO_EXTS.has(ext) || !file.mimetype.startsWith('image/')) {
    throw HttpError.badRequest('Only JPG, PNG or WEBP photos are allowed');
  }
  const relDir = `event-photos/${tenantId}`;
  const filePath = await moveInto(file, relDir, ext);
  const thumbPath = thumb ? await moveInto(thumb, `${relDir}/thumbs`, '.jpg') : undefined;

  const doc = await EventPhoto.create({
    tenantId,
    filePath,
    thumbPath,
    originalName: file.originalname,
    bytes: file.size,
    width: meta.width,
    height: meta.height,
    faces: meta.faces,
    uploadedBy: userId,
  });
  return { ...toDto(doc), faceCount: doc.faces.length };
}

export async function deleteEventPhoto(tenantId, id) {
  if (!Types.ObjectId.isValid(id)) throw HttpError.notFound('Photo not found');
  const doc = await EventPhoto.findOneAndDelete({ _id: id, tenantId }).lean();
  if (!doc) throw HttpError.notFound('Photo not found');
  await Promise.all([removeStored(doc.filePath), removeStored(doc.thumbPath)]);
}

async function activeTenantBySlug(slug) {
  const tenant = await Tenant.findOne({ slug: String(slug).toLowerCase(), isActive: true }).lean();
  if (!tenant) throw HttpError.notFound('Event not found');
  return tenant;
}

export async function getPublicEvent(slug) {
  const tenant = await activeTenantBySlug(slug);
  const photoCount = await EventPhoto.countDocuments({ tenantId: tenant._id });
  return { name: tenant.name, slug: tenant.slug, photoCount };
}

function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

const meanOf = (vectors) =>
  vectors[0].map((_, i) => vectors.reduce((sum, v) => sum + v[i], 0) / vectors.length);

// Photos of the event in which the visitor appears, best match first — and
// nothing else. `frames` are the face signatures of several selfie frames
// taken moments apart; they are used for this one search and not stored.
export async function matchEventPhotos(slug, frames) {
  const tenant = await activeTenantBySlug(slug);
  const docs = await EventPhoto.find({ tenantId: tenant._id, 'faces.0': { $exists: true } }).lean();
  const mean = meanOf(frames);

  const matches = [];
  let closest = Infinity;
  let nearMisses = 0;
  for (const doc of docs) {
    let best = Infinity; // best face in this photo that passes the rule
    let nearest = Infinity; // nearest face in this photo, passing or not
    for (const face of doc.faces) {
      if (face.descriptor.length !== mean.length) continue;
      const d = distance(face.descriptor, mean);
      if (d < nearest) nearest = d;
      if (d > MATCH_MAX || d >= best) continue;
      if (frames.every((f) => distance(face.descriptor, f) <= FRAME_MAX)) best = d;
    }
    if (nearest < closest) closest = nearest;
    if (Number.isFinite(best)) matches.push({ doc, best });
    else if (nearest <= NEAR_MISS_MAX) nearMisses += 1;
  }
  matches.sort((a, b) => a.best - b.best);
  // No face data in the log — only how close the search came, which is what
  // is needed to judge "it didn't find me" / "it showed someone else".
  logger.info(
    {
      event: tenant.slug,
      frames: frames.length,
      photosSearched: docs.length,
      matched: matches.length,
      matchDistances: matches.map((m) => Number(m.best.toFixed(3))),
      rejectedNearMisses: nearMisses,
      closest: Number.isFinite(closest) ? Number(closest.toFixed(3)) : null,
      rule: { mean: MATCH_MAX, everyFrame: FRAME_MAX },
    },
    'selfie photo search',
  );
  return { eventName: tenant.name, photos: matches.map((m) => toDto(m.doc)) };
}
