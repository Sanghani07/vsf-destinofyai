import { describe, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import {
  createEdge,
  createFloor,
  createLocation,
  createMapping,
  createVenue,
  registerAdmin,
} from './helpers.js';

// Public navigate flow — admin sets up the graph, then we call the public
// endpoints as if we were a patient (no auth header / cookie).
//
// OPENAI_API_KEY isn't set in the test env, so the intent resolver falls
// back to mapping/name matching and the instruction renderer falls back to
// its English template. No live network calls.
describe('Public navigation', () => {
  test('happy path: mapping → Dijkstra → template-rendered steps', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Public Hosp', 'public@test.io');

    const venue = await createVenue(app, a, 'City Hospital');
    const floor = await createFloor(app, a, venue, 'Ground', 0);

    const entrance = await createLocation(app, a, floor, 'Entrance', 0.1, 0.5);
    const corridor = await createLocation(app, a, floor, 'Main Corridor', 0.5, 0.5);
    const cardiology = await createLocation(app, a, floor, 'Cardiology', 0.9, 0.5);

    await createEdge(app, a, entrance, corridor);
    await createEdge(app, a, corridor, cardiology);
    await createMapping(app, a, venue, 'cardio', cardiology);

    const res = await request(app).post('/api/public/navigate').send({
      fromLocationId: entrance,
      query: 'cardio',
      language: 'en',
      accessible: false,
    });

    expect(res.status).toBe(200);
    expect(res.body.destination.id).toBe(cardiology);
    expect(res.body.destination.name).toBe('Cardiology');
    expect(res.body.route.fromLocationId).toBe(entrance);
    expect(res.body.route.toLocationId).toBe(cardiology);
    expect(res.body.route.totalDistanceM).toBe(10);

    const steps = res.body.route.steps;
    expect(steps[0]?.type).toBe('start');
    expect(steps[steps.length - 1]?.type).toBe('arrive');
    expect(steps).toHaveLength(4); // start + 2 walk + arrive
    expect(steps.every((s) => typeof s.text === 'string' && s.text.length > 0)).toBe(true);
  });

  test('returns 404 when the destination cannot be resolved', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'NoMatch', 'nomatch@test.io');

    const venue = await createVenue(app, a, 'Hospital');
    const floor = await createFloor(app, a, venue, 'G', 0);
    const entrance = await createLocation(app, a, floor, 'Entrance');

    const res = await request(app).post('/api/public/navigate').send({
      fromLocationId: entrance,
      query: 'definitely-not-a-real-thing',
      language: 'en',
      accessible: false,
    });

    expect(res.status).toBe(404);
  });

  test('returns 422 when no path exists between origin and destination', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'NoPath', 'nopath@test.io');

    const venue = await createVenue(app, a, 'Hospital');
    const floor = await createFloor(app, a, venue, 'G', 0);

    const a1 = await createLocation(app, a, floor, 'A', 0.1, 0.5);
    const isolated = await createLocation(app, a, floor, 'Isolated', 0.9, 0.5);
    await createMapping(app, a, venue, 'isolated', isolated);
    // No edges connecting A and Isolated.

    const res = await request(app).post('/api/public/navigate').send({
      fromLocationId: a1,
      query: 'isolated',
      language: 'en',
      accessible: false,
    });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NO_PATH');
  });

  test('public destinations endpoint returns patient-facing locations', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Dest List', 'dest@test.io');

    const venue = await createVenue(app, a, 'Hospital');
    const floor = await createFloor(app, a, venue, 'G', 0);

    await createLocation(app, a, floor, 'Reception');
    const radiology = await createLocation(app, a, floor, 'Radiology', 0.4, 0.5);
    void radiology;

    const res = await request(app).get(`/api/public/venues/${venue}/destinations`);
    expect(res.status).toBe(200);
    const names = res.body.destinations.map((d) => d.name).sort();
    expect(names).toEqual(['Radiology', 'Reception']);
  });
});

describe('Public vector floor map', () => {
  test('404 without a map; with one, rooms get names/types from locations but corridors never do', async () => {
    const { FloorPlan } = await import('../src/models/FloorPlan.js');
    const app = createApp();
    const a = await registerAdmin(app, 'Vector Hosp', 'vector@test.io');
    const venue = await createVenue(app, a, 'Vector Venue');
    const floor = await createFloor(app, a, venue);
    await createLocation(app, a, floor, 'Main Lift', 0.15, 0.15);
    const corridorNode = await createLocation(app, a, floor, 'Pharmacy', 0.55, 0.55);
    void corridorNode;
    const url = `/api/public/venues/${venue}/floors/${floor}/vector-map`;

    expect((await request(app).get(url)).status).toBe(404);
    expect((await request(app).get('/api/public/venues/x/floors/y/vector-map')).status).toBe(400);

    const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    await FloorPlan.create({
      tenantId: a.tenantId, venueId: venue, floorId: floor,
      fileName: 'plan.png', fileUrl: 'http://x/plan.png', publicId: 'p1',
      vectorMap: {
        version: 1, aspect: 1.3, outline: [sq(0, 0, 1, 1)],
        rooms: [
          { name: '', kind: 'space', areaSqft: 200, poly: sq(0.1, 0.1, 0.2, 0.2), labelAt: [0.15, 0.15] },
          { name: '', kind: 'corridor', areaSqft: 9000, poly: sq(0.3, 0.3, 0.9, 0.9), labelAt: [0.5, 0.5] },
        ],
      },
    });
    // Mark the lift location as type Lift.
    const { Location } = await import('../src/models/Location.js');
    await Location.updateOne({ name: 'Main Lift' }, { $set: { type: 'Lift' } });

    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    const [lift, corridor] = res.body.vectorMap.rooms;
    expect(lift).toMatchObject({ name: 'Main Lift', kind: 'lift' });
    expect(corridor).toMatchObject({ name: '', kind: 'corridor' });
  });
});
