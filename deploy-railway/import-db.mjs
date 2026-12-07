// One-time import of the local database snapshot (seed-db/dump.json).
// Runs before the server on every start, but does nothing once the
// snapshot with this hash has been imported (marker in _snapshotImports).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
const require = createRequire('/app/server/package.json');
const { MongoClient, BSON } = require('mongodb');
const file = '/app/seed-db/dump.json';
if (!fs.existsSync(file)) process.exit(0);
const text = fs.readFileSync(file, 'utf8');
const hash = crypto.createHash('sha256').update(text).digest('hex');
const client = await MongoClient.connect(process.env.MONGODB_URI);
const db = client.db();
const marker = db.collection('_snapshotImports');
if (await marker.findOne({ _id: hash })) { console.log('snapshot already imported'); await client.close(); process.exit(0); }
const dump = BSON.EJSON.parse(text.replaceAll('__PUBLIC_URL__', process.env.PUBLIC_URL), { relaxed: false });
for (const { name } of await db.listCollections().toArray()) {
  if (!name.startsWith('system.') && name !== '_snapshotImports') await db.collection(name).drop();
}
for (const [name, { docs, indexes }] of Object.entries(dump)) {
  const col = db.collection(name);
  if (docs.length) await col.insertMany(docs, { ordered: false });
  for (const { key, name: _n, v, ns, ...opts } of indexes) {
    try { await col.createIndex(key, { ...opts, name: _n }); } catch (e) { console.warn('index', name, _n, e.message); }
  }
  console.log('imported', name, docs.length);
}
await marker.insertOne({ _id: hash, at: new Date() });
await client.close();
console.log('snapshot import done');
