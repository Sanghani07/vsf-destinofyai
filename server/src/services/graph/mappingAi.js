import { z } from 'zod';
import { destinationLocationTypes } from '@destinofy/shared';
import { Types } from 'mongoose';
import { getOpenAI, openaiModels } from '../../config/openai.js';
import { Location } from '../../models/Location.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { Venue } from '../../models/Venue.js';
import { HttpError } from '../../utils/httpError.js';

const SYSTEM_PROMPT = `You generate search keywords for hospital indoor-navigation destinations.

INPUT: a JSON list of locations with id, name and type.
OUTPUT: a JSON object { "results": [{ "id": string, "keywords": string[] }] }
  - For each location, suggest 2-5 short keywords/aliases a patient might type or speak.
  - Include common name variants, synonyms, abbreviations, and one Hindi/English mix if natural.
  - Use lowercase, no punctuation.
  - Don't repeat the location's full name verbatim — focus on alternative terms.
  - Skip generic words ("room", "hospital", "the").
  - Examples:
      "Cardiology Department" → ["cardiology", "heart", "cardio", "heart doctor"]
      "X-Ray Room" → ["x-ray", "xray", "radiology", "imaging"]
      "Dr. Mehta's Office" → ["dr mehta", "mehta", "doctor mehta"]
RETURN JSON ONLY.`;

const responseSchema = z.object({
  results: z
    .array(
      z.object({
        id: z.string().min(1),
        keywords: z.array(z.string().min(1).max(80)).max(8),
      }),
    )
    .default([]),
});

export async function generateMappingSuggestions(tenantId, venueId) {
  if (!Types.ObjectId.isValid(tenantId) || !Types.ObjectId.isValid(venueId)) {
    throw HttpError.badRequest('Invalid id');
  }
  const tenant = new Types.ObjectId(tenantId);
  const venue = new Types.ObjectId(venueId);

  const venueExists = await Venue.exists({ _id: venue, tenantId: tenant });
  if (!venueExists) throw HttpError.notFound('Venue not found');

  // Only suggest mappings for "real" destinations — patients won't search for
  // junctions or corridor anchors.
  const locations = await Location.find({
    tenantId: tenant,
    venueId: venue,
    type: { $in: [...destinationLocationTypes] },
  })
    .select('_id name type')
    .lean();

  if (locations.length === 0) return [];

  const existing = await DestinationMapping.find({ tenantId: tenant, venueId: venue })
    .select('keyword')
    .lean();
  const existingKeywords = new Set(existing.map((m) => m.keyword.toLowerCase()));

  const openai = getOpenAI();
  const byId = new Map(locations.map((l) => [String(l._id), l]));

  // Batch into groups of 30 so the prompt + response never exceeds token limits.
  // A 600-room hospital in one shot causes truncated JSON and a 500 error.
  const BATCH_SIZE = 30;
  const allResults = [];

  for (let i = 0; i < locations.length; i += BATCH_SIZE) {
    const batch = locations.slice(i, i + BATCH_SIZE);
    const userPayload = JSON.stringify(
      batch.map((l) => ({ id: String(l._id), name: l.name, type: l.type })),
    );

    const completion = await openai.chat.completions.create({
      model: openaiModels.chat,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPayload },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 2000,
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) continue; // skip empty batch, don't fail the whole request

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      continue; // skip malformed batch
    }

    const result = responseSchema.safeParse(parsed);
    if (result.success) allResults.push(...result.data.results);
  }

  // Stitch the AI output back to our location records and filter out any
  // keyword that already exists in this venue (so the UI doesn't propose
  // duplicates that would fail on bulk insert).
  const suggestions = [];
  for (const r of allResults) {
    const loc = byId.get(r.id);
    if (!loc) continue;
    const fresh = [
      ...new Set(
        r.keywords
          .map((k) => k.toLowerCase().trim())
          .filter((k) => k.length > 0 && !existingKeywords.has(k)),
      ),
    ];
    if (fresh.length === 0) continue;
    suggestions.push({
      locationId: String(loc._id),
      locationName: loc.name,
      type: loc.type,
      keywords: fresh,
    });
  }
  return suggestions;
}
