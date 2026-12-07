// Fully-wired demo hospital (venue + 3 floors + plans + locations + edges
// + mappings + QR codes) so navigation can be tried without the AI
// extraction flow. Used by scripts/seedDemoData.js and, on every boot, by
// seedStaticAdmin for the test hospital (only when it has no venues).

import { randomBytes } from 'node:crypto';
import { Venue } from '../../models/Venue.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { QrCode } from '../../models/QrCode.js';

export const DEMO_VENUE_NAME = 'Parul Sevashram General Hospital';

// placehold.co serves a flat coloured rectangle with text — good enough
// for the patient map to render with location dots overlaid on top.
// Replace these once the admin uploads real floor-plan images.
function planImage(label) {
  return `https://placehold.co/1600x1000/0f172a/22d3ee/png?text=${encodeURIComponent(label)}&font=poppins`;
}

const newCode = () => randomBytes(9).toString('base64url');

// Floor-plan "world" in metres, used to convert normalised [0..1] coords
// into edge distances so Dijkstra has realistic weights.
const PLAN_W = 80;
const PLAN_H = 50;
const dist = (a, b) => {
  const dx = (a.x - b.x) * PLAN_W;
  const dy = (a.y - b.y) * PLAN_H;
  return Math.round(Math.sqrt(dx * dx + dy * dy) * 10) / 10;
};

// Creates the demo hospital for `tenantId`. Returns the venue and the two
// QR codes so callers can print patient links.
export async function createDemoHospital(tenantId) {
  const venue = await Venue.create({
    tenantId,
    name: DEMO_VENUE_NAME,
    address: 'Parul Sevashram Hospital, Limda, Waghodia, Vadodara, Gujarat 391760',
    // Google Maps pin for Parul Sevashram Hospital.
    lat: 22.288363,
    lng: 73.3654738,
    entryPoints: ['Main Entrance', 'OPD Entrance'],
  });

  const ground = await Floor.create({ tenantId, venueId: venue._id, name: 'Ground Floor', order: 0 });
  const first = await Floor.create({ tenantId, venueId: venue._id, name: 'First Floor', order: 1 });
  const second = await Floor.create({ tenantId, venueId: venue._id, name: 'Second Floor', order: 2 });

  const plan = (floor, label, slug) =>
    FloorPlan.create({
      tenantId, venueId: venue._id, floorId: floor._id,
      fileName: `${slug}.png`, fileUrl: planImage(label),
      publicId: `demo/${slug}`, version: 1, isCurrent: true,
      widthMeters: PLAN_W, heightMeters: PLAN_H, scale: 1,
      aiStatus: 'approved',
    });
  const planG = await plan(ground, 'Ground Floor', 'ground-floor');
  const plan1 = await plan(first, 'First Floor', 'first-floor');
  const plan2 = await plan(second, 'Second Floor', 'second-floor');

  const loc = (floor, planId, name, type, x, y) =>
    Location.create({
      tenantId, venueId: venue._id, floorId: floor._id, floorPlanId: planId,
      name, type, x, y, status: 'approved',
    });

  const edge = (a, b, type = 'walk', extra = {}) =>
    NavigationEdge.create({
      tenantId, venueId: venue._id,
      fromLocationId: a._id, toLocationId: b._id,
      type,
      distanceM: extra.distanceM ?? dist(a, b),
      direction: extra.direction ?? null,
      accessible: extra.accessible ?? type !== 'stairs',
      landmark: extra.landmark ?? null,
      bidirectional: true,
    });

  // ---------- Ground floor ----------
  const gEntrance = await loc(ground, planG._id, 'Main Entrance',    'Entrance',   0.08, 0.50);
  const gRecept   = await loc(ground, planG._id, 'Reception',        'Department', 0.22, 0.50);
  const gOPD      = await loc(ground, planG._id, 'OPD',              'Department', 0.40, 0.30);
  const gPharm    = await loc(ground, planG._id, 'Pharmacy',         'Service',    0.40, 0.70);
  const gCardio   = await loc(ground, planG._id, 'Cardiology',       'Department', 0.62, 0.25);
  const gEmer     = await loc(ground, planG._id, 'Emergency',        'Department', 0.62, 0.75);
  const gCafe     = await loc(ground, planG._id, 'Cafeteria',        'Service',    0.88, 0.78);
  const gRest     = await loc(ground, planG._id, 'Restroom (G)',     'Restroom',   0.88, 0.22);
  const gLift     = await loc(ground, planG._id, 'Lift Lobby (G)',   'Lift',       0.55, 0.50);
  const gStairs   = await loc(ground, planG._id, 'Stairs (G)',       'Stairs',     0.48, 0.50);

  await edge(gEntrance, gRecept, 'walk', { landmark: 'Lobby' });
  await edge(gRecept,   gOPD,    'walk', { direction: 'slight-right', landmark: 'Reception desk' });
  await edge(gRecept,   gPharm,  'walk', { direction: 'slight-right' });
  await edge(gRecept,   gLift);
  await edge(gOPD,      gCardio, 'walk', { direction: 'right' });
  await edge(gPharm,    gEmer,   'walk', { direction: 'right' });
  await edge(gLift,     gStairs);
  await edge(gLift,     gCardio, 'walk', { direction: 'slight-left' });
  await edge(gLift,     gEmer,   'walk', { direction: 'slight-right' });
  await edge(gCafe,     gEmer);
  await edge(gRest,     gCardio);

  // ---------- First floor ----------
  const fLift   = await loc(first, plan1._id, 'Lift Lobby (1)', 'Lift',       0.55, 0.50);
  const fStairs = await loc(first, plan1._id, 'Stairs (1)',     'Stairs',     0.48, 0.50);
  const fRadio  = await loc(first, plan1._id, 'Radiology',      'Department', 0.30, 0.35);
  const fXray   = await loc(first, plan1._id, 'X-Ray Lab',      'Service',    0.30, 0.65);
  const fPath   = await loc(first, plan1._id, 'Pathology Lab',  'Service',    0.78, 0.65);
  const fENT    = await loc(first, plan1._id, 'ENT',            'Department', 0.78, 0.30);
  const fPeds   = await loc(first, plan1._id, 'Pediatrics',     'Department', 0.18, 0.20);
  const fRest   = await loc(first, plan1._id, 'Restroom (1)',   'Restroom',   0.88, 0.18);

  await edge(fLift,  fRadio);
  await edge(fLift,  fXray);
  await edge(fLift,  fENT);
  await edge(fLift,  fPath);
  await edge(fLift,  fStairs);
  await edge(fRadio, fXray);
  await edge(fRadio, fPeds);
  await edge(fENT,   fRest);
  await edge(fENT,   fPath);

  // ---------- Second floor ----------
  const sLift   = await loc(second, plan2._id, 'Lift Lobby (2)',     'Lift',       0.55, 0.50);
  const sStairs = await loc(second, plan2._id, 'Stairs (2)',         'Stairs',     0.48, 0.50);
  const sICU    = await loc(second, plan2._id, 'ICU',                'Department', 0.30, 0.30);
  const sOT     = await loc(second, plan2._id, 'Operation Theatre',  'Department', 0.30, 0.70);
  const sWardA  = await loc(second, plan2._id, 'Ward A',             'Room',       0.78, 0.30);
  const sWardB  = await loc(second, plan2._id, 'Ward B',             'Room',       0.78, 0.70);
  const sLounge = await loc(second, plan2._id, "Doctors' Lounge",    'Service',    0.88, 0.50);
  const sRest   = await loc(second, plan2._id, 'Restroom (2)',       'Restroom',   0.18, 0.85);

  await edge(sLift,  sICU);
  await edge(sLift,  sOT);
  await edge(sLift,  sWardA);
  await edge(sLift,  sWardB);
  await edge(sLift,  sStairs);
  await edge(sLift,  sLounge);
  await edge(sICU,   sOT);
  await edge(sWardA, sWardB);
  await edge(sOT,    sRest);

  // ---------- Inter-floor links ----------
  // Lifts are wheelchair-accessible; stairs are not.
  await edge(gLift,   fLift,   'lift',   { distanceM: 4, accessible: true,  landmark: 'Lift' });
  await edge(fLift,   sLift,   'lift',   { distanceM: 4, accessible: true,  landmark: 'Lift' });
  await edge(gStairs, fStairs, 'stairs', { distanceM: 5, accessible: false, landmark: 'Stairs' });
  await edge(fStairs, sStairs, 'stairs', { distanceM: 5, accessible: false, landmark: 'Stairs' });

  // Visual link metadata used by the floor switcher to highlight the
  // corresponding lift/stair on the next floor.
  await Location.updateOne({ _id: gLift._id   }, { connectsToLocationId: fLift._id });
  await Location.updateOne({ _id: fLift._id   }, { connectsToLocationId: sLift._id });
  await Location.updateOne({ _id: gStairs._id }, { connectsToLocationId: fStairs._id });
  await Location.updateOne({ _id: fStairs._id }, { connectsToLocationId: sStairs._id });

  // ---------- Destination mappings ----------
  const mappings = [
    ['cardio', gCardio, 'Department'],
    ['cardiology', gCardio, 'Department'],
    ['heart', gCardio, 'Department'],
    ['opd', gOPD, 'Department'],
    ['out patient', gOPD, 'Department'],
    ['emergency', gEmer, 'Department'],
    ['er', gEmer, 'Department'],
    ['casualty', gEmer, 'Department'],
    ['pharmacy', gPharm, 'Service'],
    ['medicines', gPharm, 'Service'],
    ['reception', gRecept, 'Department'],
    ['help desk', gRecept, 'Department'],
    ['cafe', gCafe, 'Service'],
    ['canteen', gCafe, 'Service'],
    ['food', gCafe, 'Service'],
    ['radiology', fRadio, 'Department'],
    ['x-ray', fXray, 'Service'],
    ['xray', fXray, 'Service'],
    ['pathology', fPath, 'Service'],
    ['lab', fPath, 'Service'],
    ['blood test', fPath, 'Service'],
    ['ent', fENT, 'Department'],
    ['pediatrics', fPeds, 'Department'],
    ['kids', fPeds, 'Department'],
    ['icu', sICU, 'Department'],
    ['intensive care', sICU, 'Department'],
    ['operation theatre', sOT, 'Department'],
    ['ot', sOT, 'Department'],
    ['surgery', sOT, 'Department'],
    ['ward a', sWardA, 'Room'],
    ['ward b', sWardB, 'Room'],
    ['doctors lounge', sLounge, 'Service'],
  ];
  for (const [kw, l, t] of mappings) {
    await DestinationMapping.create({
      tenantId, venueId: venue._id,
      keyword: kw, locationId: l._id, type: t,
    });
  }

  // ---------- QR codes ----------
  const qrEntrance = await QrCode.create({
    tenantId, venueId: venue._id, floorId: ground._id, locationId: gEntrance._id,
    code: newCode(), label: 'Main Entrance',
  });
  const qrOpd = await QrCode.create({
    tenantId, venueId: venue._id, floorId: ground._id, locationId: gOPD._id,
    code: newCode(), label: 'OPD Entrance',
  });

  return { venue, qrCodes: [qrEntrance, qrOpd] };
}
