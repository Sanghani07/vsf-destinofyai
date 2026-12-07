import { z } from 'zod';
import { locationTypes } from '@destinofy/shared';
import { getOpenAI, openaiModels } from '../../config/openai.js';
import { HttpError } from '../../utils/httpError.js';

const SYSTEM_PROMPT = `You are an expert at hospital navigation data.
An admin has manually annotated a hospital floor plan with room nodes and corridor edges.
Your job is to clean up the names and types — NOT the graph structure.

Rules:
1. Expand abbreviations to full clinical names:
   OT → Operation Theatre, ICU → Intensive Care Unit, OPD → Outpatient Department,
   CT → CT Scan, MRI → MRI Room, USG → Ultrasound Room, ECG → ECG Room,
   ICCU → Coronary Care Unit, PICU → Paediatric ICU, SICU → Surgical ICU
2. Use Title Case consistently.
3. Fix obvious typos in room names.
4. If a room's type is clearly wrong (e.g. type "Room" but name contains "Lift"), correct the type.
5. Valid types: Room, Department, Service, Entrance, Lift, Stairs, Ramp, Junction, Restroom, Other,
   and for event / campus maps: Circle, Checkpoint, Block, Ground, Gate, Office, Classroom.
   Keep a location's type within the same family it already uses (hospital or event).
6. Do NOT rename corridors/junctions unless the name is meaningless noise.
7. Do NOT add or remove nodes or edges — only edit name and type fields.
8. Return ONLY valid JSON, no markdown fences.

Input: { "locations": [{ "id", "name", "type" }] }
Output: { "locations": [{ "id", "name", "type" }], "changes": ["Changed 'OT' → 'Operation Theatre'", ...] }`;

const responseSchema = z.object({
  locations: z.array(z.object({
    id:   z.string(),
    name: z.string(),
    type: z.enum(locationTypes),
  })),
  changes: z.array(z.string()).default([]),
});

/**
 * Sends a floor's locations to GPT-4o for name/type normalisation.
 * Returns the corrected list + a human-readable change log.
 * Does NOT write to the database — caller decides whether to apply.
 *
 * @param {Array<{id: string, name: string, type: string}>} locations
 * @returns {Promise<{locations: Array, changes: string[]}>}
 */
export async function cleanupGraphWithAI(locations) {
  if (!locations || locations.length === 0) {
    throw HttpError.badRequest('No locations provided');
  }

  // Only send meaningful nodes to GPT — unnamed junctions add no value
  const toClean = locations.filter(
    (l) => l.type !== 'Junction' || l.name.trim().length > 0,
  );

  const openai = getOpenAI();

  // Batch into groups of 30 — large floors (100+ nodes) cause token overflow
  // and truncated JSON in a single call, resulting in a 500 error.
  const BATCH_SIZE = 30;
  const corrected = new Map();
  const allChanges = [];

  for (let i = 0; i < toClean.length; i += BATCH_SIZE) {
    const batch = toClean.slice(i, i + BATCH_SIZE);
    const payload = JSON.stringify({
      locations: batch.map((l) => ({ id: l.id, name: l.name, type: l.type })),
    });

    const completion = await openai.chat.completions.create({
      model: openaiModels.chat,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: payload },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
      max_tokens: 2000,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) continue; // skip empty batch, don't fail the whole request

    let parsed;
    try { parsed = JSON.parse(content); }
    catch { continue; } // skip malformed batch

    const result = responseSchema.safeParse(parsed);
    if (!result.success) continue;

    for (const l of result.data.locations) corrected.set(l.id, l);
    allChanges.push(...result.data.changes);
  }

  // Merge back — anything not returned by AI (skipped junctions, failed
  // batches) keeps its original values unchanged.
  const merged = locations.map((l) => corrected.get(l.id) ?? l);

  return { locations: merged, changes: allChanges };
}
