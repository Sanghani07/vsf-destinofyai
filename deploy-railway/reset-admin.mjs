// Sets an organisation admin's password on start, when the Railway variables
// RESET_ADMIN_TENANT (slug), RESET_ADMIN_EMAIL and RESET_ADMIN_PASSWORD are set.
// Remove the variables afterwards. Does nothing when they're not set.
import { createRequire } from 'node:module';
const { RESET_ADMIN_TENANT: slug, RESET_ADMIN_EMAIL: email, RESET_ADMIN_PASSWORD: password } = process.env;
if (!slug || !email || !password) process.exit(0);
const require = createRequire('/app/server/package.json');
const { MongoClient } = require('mongodb');
const bcrypt = require('bcryptjs');
const client = await MongoClient.connect(process.env.MONGODB_URI);
const db = client.db();
const tenant = await db.collection('tenants').findOne({ slug });
if (!tenant) { console.log('reset-admin: no tenant', slug); await client.close(); process.exit(0); }
const r = await db.collection('users').updateOne(
  { tenantId: tenant._id, email: email.toLowerCase() },
  {
    $set: { passwordHash: await bcrypt.hash(password, 12), failedLoginCount: 0, forcePasswordChange: false, isActive: true },
    $unset: { lockedUntil: '' },
    $inc: { tokenVersion: 1 },
  },
);
console.log(`reset-admin: ${tenant.name} ${email} matched=${r.matchedCount} modified=${r.modifiedCount}`);
await client.close();
