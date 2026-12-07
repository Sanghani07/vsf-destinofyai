// Loads a vector room map (from scripts/vectorize_dxf.py) onto a floor's
// current floor plan, so patients see the clean Google-style map.
//
// Usage:  node scripts/importVectorMap.js <floorId> <map.json>
//         node scripts/importVectorMap.js <floorId> --clear
import fs from 'node:fs';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { FloorPlan } from '../src/models/FloorPlan.js';

const [floorId, file] = process.argv.slice(2);
if (!floorId || !file) {
  console.error('Usage: node scripts/importVectorMap.js <floorId> <map.json | --clear>');
  process.exit(1);
}

let vectorMap = null;
if (file !== '--clear') {
  vectorMap = JSON.parse(fs.readFileSync(file, 'utf8'));
  // v1 (scripts/vectorize_dxf.py): rooms[] with fraction polygons.
  // v2 (scripts/dxf_linework.py): layers{} of SVG paths + texts[], 0..10000 units.
  const ok =
    (Array.isArray(vectorMap.rooms) &&
      vectorMap.rooms.every((r) => Array.isArray(r.poly) && r.poly.every((p) => p.every((v) => v >= -0.05 && v <= 1.05)))) ||
    (vectorMap.version === 2 && vectorMap.layers && typeof vectorMap.layers.walls === 'string' && Array.isArray(vectorMap.texts));
  if (!ok) {
    console.error('Not a vector map (expected v1 rooms[] or v2 layers{} + texts[]).');
    process.exit(1);
  }
}

await mongoose.connect(env.MONGODB_URI);
const plan = await FloorPlan.findOne({ floorId, isCurrent: true });
if (!plan) {
  console.error(`No current floor plan for floor ${floorId}.`);
  process.exit(1);
}
plan.vectorMap = vectorMap;
plan.markModified('vectorMap');
await plan.save();
console.log(
  vectorMap
    ? `Vector map v${vectorMap.version ?? 1} loaded on plan "${plan.fileName}".`
    : `Vector map cleared from plan "${plan.fileName}".`,
);
await mongoose.disconnect();
