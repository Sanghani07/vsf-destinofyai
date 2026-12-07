// The test hospital's map data (venues, floors, plans, locations, edges,
// mappings, QR codes) kept in the "data" section of destinofy.map.json at
// the project root — the same file that holds the map theme — so the data
// survives a wiped or brand-new database.
//
//   - Every boot / timer / shutdown with data → "data" is refreshed from the
//     DB (only when it changed, so the file isn't rewritten needlessly).
//   - Boot with an empty DB → "data" is restored (same _ids, so QR links
//     keep working), re-pointed at the current tenant.
//
// Only the "data" key is written; "theme" and anything else is preserved.
// Raw collection access (not models) so every stored field round-trips
// exactly. Extended JSON (relaxed) keeps ObjectIds and Dates typed while
// numbers and strings stay readable.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;

export const SNAPSHOT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../destinofy.map.json',
);

const COLLECTIONS = [
  'venues',
  'floors',
  'floorPlans',
  'locations',
  'navigationEdges',
  'destinationMappings',
  'qrCodes',
];

const live = { isDeleted: { $ne: true } };

function readMapFile() {
  if (!fs.existsSync(SNAPSHOT_PATH)) return {};
  return JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf8'));
}

// Writes the tenant's live map data into destinofy.map.json → "data".
// Returns per-collection counts, or null when the tenant has no venues
// (an empty DB must never overwrite good data).
export async function exportTestHospital(tenantId) {
  const db = mongoose.connection.db;
  const collections = {};
  for (const name of COLLECTIONS) {
    collections[name] = await db.collection(name).find({ tenantId, ...live }).toArray();
  }
  if (collections.venues.length === 0) return null;

  const file = readMapFile();
  const next = EJSON.serialize(collections, { relaxed: true });
  if (JSON.stringify(file.data?.collections) !== JSON.stringify(next)) {
    file.data = { savedAt: new Date().toISOString(), collections: next };
    const tmp = `${SNAPSHOT_PATH}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`);
    fs.renameSync(tmp, SNAPSHOT_PATH);
  }
  return countsOf(collections);
}

// Restores "data" into `tenantId`. Returns counts, or null when there is no
// data or its venues still exist in the DB (even soft-deleted — an admin's
// deliberate delete is respected, and _ids would clash).
export async function restoreTestHospital(tenantId) {
  const saved = readMapFile().data?.collections;
  if (!saved) return null;
  const collections = EJSON.deserialize(saved, { relaxed: true });
  const venueIds = (collections.venues ?? []).map((v) => v._id);
  if (venueIds.length === 0) return null;

  const db = mongoose.connection.db;
  if (await db.collection('venues').countDocuments({ _id: { $in: venueIds } })) return null;

  for (const name of COLLECTIONS) {
    const docs = (collections[name] ?? []).map((d) => ({ ...d, tenantId }));
    if (docs.length) await db.collection(name).insertMany(docs, { ordered: false });
  }
  return countsOf(collections);
}

function countsOf(data) {
  return Object.fromEntries(COLLECTIONS.map((n) => [n, data[n]?.length ?? 0]));
}
