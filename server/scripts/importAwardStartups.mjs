// Loads the People's Choice award startups (scripts/data/vsf-award-startups.json)
// into an event organisation. Same names are updated, never duplicated.
//
//   node scripts/importAwardStartups.mjs [tenant-slug] [data.json]

import fs from 'node:fs';
import { connectDb, disconnectDb } from '../src/config/db.js';
import { Tenant } from '../src/models/Tenant.js';
import { AwardStartup } from '../src/models/AwardStartup.js';

const [slug = 'vadodara-startup-festival', file = new URL('./data/vsf-award-startups.json', import.meta.url)] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(file, 'utf8'));

await connectDb();
const tenant = await Tenant.findOne({ slug }).select('_id name').lean();
if (!tenant) {
  console.error(`No organisation with slug "${slug}"`);
  process.exit(1);
}
let added = 0;
let updated = 0;
for (const [i, row] of rows.entries()) {
  const r = await AwardStartup.updateOne(
    { tenantId: tenant._id, name: row.name },
    { $set: { ...row }, $setOnInsert: { order: i + 1 } },
    { upsert: true },
  );
  if (r.upsertedCount) added += 1;
  else updated += 1;
}
await disconnectDb();
process.stdout.write(`${tenant.name}: ${added} added, ${updated} updated\n`);
process.exit(0);
