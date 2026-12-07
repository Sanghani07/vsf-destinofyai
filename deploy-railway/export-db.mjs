// Exports the local MongoDB (server/.env MONGODB_URI) to a snapshot file that
// import-db.mjs loads on Railway. Run from server/:  node ../deploy-railway/export-db.mjs <uri> <out.json>
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(process.cwd() + '/package.json');
const { MongoClient, BSON } = require('mongodb');
const [uri, out] = process.argv.slice(2);
const client = await MongoClient.connect(uri);
const db = client.db();
const dump = {};
for (const { name, type } of await db.listCollections().toArray()) {
  if (type !== 'collection' || name.startsWith('system.') || name === '_snapshotImports') continue;
  const docs = await db.collection(name).find().toArray();
  const indexes = (await db.collection(name).indexes()).filter((i) => i.name !== '_id_');
  dump[name] = { docs, indexes };
  console.log(`  ${name}: ${docs.length}`);
}
// Local addresses → the hosted address (filled in on import).
const text = BSON.EJSON.stringify(dump, { relaxed: false }).replace(/http:\/\/localhost:4[01]00/g, '__PUBLIC_URL__');
fs.writeFileSync(out, text);
await client.close();
