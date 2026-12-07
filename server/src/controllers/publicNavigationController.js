import {
  getPublicVenue,
  listPublicDestinations,
  navigate,
  getFloorGraph,
  getFloorVectorMap,
} from '../services/navigation/navigateService.js';
import { resolveQr } from '../services/navigation/qrService.js';
import { getFloorWorld, getVenueWorld } from '../services/world/worldService.js';

export async function navigateHandler(req, res) {
  const result = await navigate({
    fromLocationId: req.body.fromLocationId,
    query: req.body.query,
    language: req.body.language,
    accessible: req.body.accessible,
    meta: {
      ip: req.ip,
      userAgent: req.get('user-agent') ?? undefined,
      sessionId: typeof req.body.sessionId === 'string' ? req.body.sessionId : undefined,
      source: 'web',
    },
  });
  res.json(result);
}

export async function resolveQrHandler(req, res) {
  const code = req.params.code ?? '';
  const result = await resolveQr(code);
  res.json(result);
}

export async function publicVenueHandler(req, res) {
  res.json({ venue: await getPublicVenue(req.params.venueId ?? '') });
}

export async function venueWorldHandler(req, res) {
  const world = await getVenueWorld(req.params.venueId ?? '', { refresh: req.query.refresh === '1' });
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ world });
}

export async function destinationsHandler(req, res) {
  const venueId = req.params.venueId ?? '';
  const destinations = await listPublicDestinations(venueId);
  res.json({ destinations });
}

export async function floorGraphHandler(req, res) {
  const { venueId, floorId } = req.params;
  const graph = await getFloorGraph(venueId, floorId);
  res.json(graph);
}

export async function floorVectorMapHandler(req, res) {
  const { venueId, floorId } = req.params;
  res.set('Cache-Control', 'public, max-age=300');
  res.json(await getFloorVectorMap(venueId, floorId));
}

export async function floorWorldHandler(req, res) {
  const world = await getFloorWorld(req.params.venueId ?? '', req.params.floorId ?? '', { refresh: req.query.refresh === '1' });
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ world });
}
