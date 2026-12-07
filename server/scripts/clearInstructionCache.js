// Wipes all InstructionCache documents so the next navigation request
// regenerates fresh instructions with the current renderer logic.
//
// Usage:  node scripts/clearInstructionCache.js

import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { InstructionCache } from '../src/models/InstructionCache.js';

await mongoose.connect(env.MONGODB_URI);

const result = await InstructionCache.deleteMany({});
console.log(`Deleted ${result.deletedCount} cached instruction set(s).`);

await mongoose.disconnect();
