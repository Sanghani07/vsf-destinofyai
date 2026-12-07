import { Types } from 'mongoose';
import { destinationLocationTypes } from '@destinofy/shared';
import { z } from 'zod';
import { Location } from '../../models/Location.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { getOpenAI, openaiModels } from '../../config/openai.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

const aiResponseSchema = z.object({
  locationId: z.string().nullable(),
  reason: z.string().optional(),
});

// Resolve a free-text query to a destination location.
//
//   1. Exact keyword match in DestinationMapping (case-insensitive).
//   2. Substring match against location name + aliases.
//   3. GPT-4o-mini disambiguates against the venue's destinations
//      (only if OPENAI_API_KEY is configured).
//
// Returns null if nothing matches.
export async function resolveIntent({ tenantId, venueId, query }) {
  const tenant = new Types.ObjectId(tenantId);
  const venue = new Types.ObjectId(venueId);
  // Case and extra spaces never matter ("BBA  GROUND" = "bba ground").
  const normalised = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalised) return null;

  // 1. Exact keyword match.
  const exact = await DestinationMapping.findOne({
    tenantId: tenant,
    venueId: venue,
    keyword: normalised,
  })
    .select('locationId')
    .lean();
  if (exact) {
    return { locationId: String(exact.locationId), resolution: 'mapping' };
  }

  // 2. Name + alias substring against approved, patient-discoverable types.
  const candidates = await Location.find({
    tenantId: tenant,
    venueId: venue,
    type: { $in: [...destinationLocationTypes] },
  })
    .select('_id name type aliases')
    .lean();

  const nameHit = candidates.find((c) => {
    const lname = c.name.toLowerCase().replace(/\s+/g, ' ').trim();
    if (lname === normalised || lname.includes(normalised) || normalised.includes(lname)) {
      return true;
    }
    return c.aliases?.some((a) => {
      const la = a.toLowerCase().replace(/\s+/g, ' ').trim();
      return la === normalised || la.includes(normalised);
    });
  });
  if (nameHit) return { locationId: String(nameHit._id), resolution: 'name_match' };

  // 3. AI fallback. Only if we have a key configured.
  if (!env.OPENAI_API_KEY || candidates.length === 0) return null;

  try {
    const openai = getOpenAI();
    const compact = candidates.map((c) => ({
      id: String(c._id),
      name: c.name,
      type: c.type,
      ...(c.aliases?.length ? { aliases: c.aliases } : {}),
    }));

    const completion = await openai.chat.completions.create({
      model: openaiModels.chat,
      response_format: { type: 'json_object' },
      max_tokens: 120,
      temperature: 0.1,
      messages: [
        {
          role: 'system',
          content: [
            'You are a hospital indoor-navigation intent resolver.',
            'Given a patient query and a list of candidate destinations, return the single best match.',
            'Match charitably across languages, abbreviations, doctor titles, common synonyms.',
            'Output JSON: { "locationId": <id from list> | null, "reason": <short> }.',
            'Return null if no candidate is plausibly what the patient meant.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: `Query: ${query}\nCandidates: ${JSON.stringify(compact)}`,
        },
      ],
    });

    const content = completion.choices[0]?.message?.content;
    if (!content) return null;
    const parsed = aiResponseSchema.safeParse(JSON.parse(content));
    if (!parsed.success || !parsed.data.locationId) return null;
    if (!candidates.some((c) => String(c._id) === parsed.data.locationId)) return null;
    return { locationId: parsed.data.locationId, resolution: 'ai' };
  } catch (err) {
    logger.warn({ err, query }, 'AI intent resolver failed');
    return null;
  }
}
