// Seeds one fully-wired demo hospital (venue + floors + plans + locations
// + edges + mappings + QR codes) for an existing tenant so the navigation
// UI can be demoed without going through the AI extraction flow. The
// hospital itself is defined in src/services/demo/demoHospital.js.
//
// Usage:   node scripts/seedDemoData.js [tenant-slug]
//          (default slug: parul-sevashram)
//
// Idempotent at the venue level: if a venue named "Parul Sevashram General
// Hospital" already exists for the tenant, the script bails out and asks
// you to delete it first via the admin UI. That keeps re-runs cheap and
// avoids stacking duplicate floors/locations.

import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { Tenant } from '../src/models/Tenant.js';
import { Venue } from '../src/models/Venue.js';
import { Floor } from '../src/models/Floor.js';
import { FloorPlan } from '../src/models/FloorPlan.js';
import { Location } from '../src/models/Location.js';
import { NavigationEdge } from '../src/models/NavigationEdge.js';
import { DestinationMapping } from '../src/models/DestinationMapping.js';
import { QrCode } from '../src/models/QrCode.js';
import { DEMO_VENUE_NAME, createDemoHospital } from '../src/services/demo/demoHospital.js';

const tenantSlug = process.argv[2] || 'parul-sevashram';

async function main() {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected to MongoDB');

  let tenant = await Tenant.findOne({ slug: tenantSlug, isActive: true });
  if (!tenant) {
    console.log(`Tenant "${tenantSlug}" not found. Creating it...`);
    tenant = await Tenant.create({
      name: 'Parul Sevashram',
      slug: tenantSlug,
      isActive: true
    });
  }
  const tenantId = tenant._id;
  console.log(`Tenant: ${tenant.name} (${tenant._id})`);

  const existing = await Venue.findOne({ tenantId, name: DEMO_VENUE_NAME });
  if (existing) {
    console.log(
      `Venue "${DEMO_VENUE_NAME}" already exists — nothing to do.\n` +
        `Delete it from the admin UI (Venues → ⋯ → Delete) and re-run to reseed.`,
    );
    await mongoose.disconnect();
    return;
  }

  const { venue, qrCodes } = await createDemoHospital(tenantId);
  console.log(`Venue created: ${venue.name}`);

  const clientBase = (env.CLIENT_ORIGIN ?? 'http://localhost:5173').replace(/\/$/, '');
  console.log('\nTry these patient links:');
  for (const qr of qrCodes) console.log(`  ${qr.label.padEnd(13)} → ${clientBase}/s/${qr.code}`);

  const counts = await Promise.all([
    Venue.countDocuments({ tenantId }),
    Floor.countDocuments({ tenantId }),
    FloorPlan.countDocuments({ tenantId }),
    Location.countDocuments({ tenantId }),
    NavigationEdge.countDocuments({ tenantId }),
    DestinationMapping.countDocuments({ tenantId }),
    QrCode.countDocuments({ tenantId }),
  ]);
  console.log('\nFinal counts:', {
    venues: counts[0], floors: counts[1], floorPlans: counts[2],
    locations: counts[3], edges: counts[4], mappings: counts[5], qrCodes: counts[6],
  });

  await mongoose.disconnect();
  console.log('\nDone. Open the admin Venues page to see the seeded hospital.');
}

main().catch(async (err) => {
  console.error('\nSeed failed:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
