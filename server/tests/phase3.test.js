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

describe('Cross-tenant isolation — Phase 3 (locations, edges, mappings)', () => {
  test('Tenant A cannot create a location on Tenant B floor', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Loc A', 'loc-a@test.io');
    const b = await registerAdmin(app, 'Loc B', 'loc-b@test.io');

    const venueB = await createVenue(app, b, 'Venue B');
    const floorB = await createFloor(app, b, venueB, 'Ground');

    const res = await request(app)
      .post('/api/locations')
      .set('Cookie', a.cookie)
      .send({ floorId: floorB, name: 'Sneaky Room', type: 'Room', x: 0.5, y: 0.5 });
    expect(res.status).toBe(404);
  });

  test('Tenant A cannot list, edit, or delete Tenant B locations', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'List A', 'list-a@test.io');
    const b = await registerAdmin(app, 'List B', 'list-b@test.io');

    const venueB = await createVenue(app, b, 'Venue B');
    const floorB = await createFloor(app, b, venueB);
    const locB = await createLocation(app, b, floorB, 'Lab');

    const list = await request(app)
      .get(`/api/locations/by-floor/${floorB}`)
      .set('Cookie', a.cookie);
    expect(list.status).toBe(404);

    const update = await request(app)
      .patch(`/api/locations/${locB}`)
      .set('Cookie', a.cookie)
      .send({ name: 'pwned' });
    expect(update.status).toBe(404);

    const del = await request(app).delete(`/api/locations/${locB}`).set('Cookie', a.cookie);
    expect(del.status).toBe(404);
  });

  test('Tenant A cannot create an edge between two Tenant B locations', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Edge A', 'edge-a@test.io');
    const b = await registerAdmin(app, 'Edge B', 'edge-b@test.io');

    const venueB = await createVenue(app, b, 'Venue B');
    const floorB = await createFloor(app, b, venueB);
    const locB1 = await createLocation(app, b, floorB, 'A', 0.1, 0.1);
    const locB2 = await createLocation(app, b, floorB, 'B', 0.2, 0.2);

    const tryEdge = await request(app)
      .post('/api/edges')
      .set('Cookie', a.cookie)
      .send({
        fromLocationId: locB1,
        toLocationId: locB2,
        type: 'walk',
        distanceM: 3,
        accessible: true,
        bidirectional: true,
      });
    expect(tryEdge.status).toBe(404);
  });

  test('Edges with cross-venue endpoints are rejected', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Cross A', 'cross-a@test.io');

    const venue1 = await createVenue(app, a, 'V1');
    const venue2 = await createVenue(app, a, 'V2');
    const floor1 = await createFloor(app, a, venue1);
    const floor2 = await createFloor(app, a, venue2);
    const loc1 = await createLocation(app, a, floor1, 'L1');
    const loc2 = await createLocation(app, a, floor2, 'L2');

    const res = await request(app)
      .post('/api/edges')
      .set('Cookie', a.cookie)
      .send({
        fromLocationId: loc1,
        toLocationId: loc2,
        type: 'walk',
        distanceM: 3,
        accessible: true,
        bidirectional: true,
      });
    expect(res.status).toBe(400);
  });

  test('Tenant A cannot create a mapping pointing to Tenant B location', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Map A', 'map-a@test.io');
    const b = await registerAdmin(app, 'Map B', 'map-b@test.io');

    const venueA = await createVenue(app, a, 'Venue A');
    const venueB = await createVenue(app, b, 'Venue B');
    const floorB = await createFloor(app, b, venueB);
    const locB = await createLocation(app, b, floorB, 'B Room');

    const res = await request(app)
      .post(`/api/mappings/by-venue/${venueA}`)
      .set('Cookie', a.cookie)
      .send({ keyword: 'sneak', locationId: locB, type: 'Room' });
    expect(res.status).toBe(404);
  });
});

describe('Cascade deletes', () => {
  test('Deleting a venue removes its floors, plans, locations, edges, and mappings', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Cascade A', 'cascade@test.io');

    const venue = await createVenue(app, a, 'Venue');
    const floor = await createFloor(app, a, venue);
    const loc1 = await createLocation(app, a, floor, 'A', 0.1, 0.1);
    const loc2 = await createLocation(app, a, floor, 'B', 0.2, 0.2);
    await createEdge(app, a, loc1, loc2);
    await createMapping(app, a, venue, 'kw1', loc1);

    const del = await request(app).delete(`/api/venues/${venue}`).set('Cookie', a.cookie);
    expect(del.status).toBe(204);

    const floors = await request(app)
      .get(`/api/venues/${venue}/floors`)
      .set('Cookie', a.cookie);
    expect(floors.status).toBe(404);

    const locs = await request(app)
      .get(`/api/locations/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(locs.status).toBe(200);
    expect(locs.body.locations).toEqual([]);

    const edges = await request(app)
      .get(`/api/edges/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(edges.status).toBe(200);
    expect(edges.body.edges).toEqual([]);
  });

  test('Deleting a floor cascades its locations and the edges touching them', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Floor Cascade', 'floor-cascade@test.io');

    const venue = await createVenue(app, a, 'Venue');
    const floor1 = await createFloor(app, a, venue, 'G', 0);
    const floor2 = await createFloor(app, a, venue, 'F1', 1);

    const f1Loc = await createLocation(app, a, floor1, 'A');
    const f2LocA = await createLocation(app, a, floor2, 'B');
    const f2LocB = await createLocation(app, a, floor2, 'C', 0.4, 0.4);
    await createEdge(app, a, f1Loc, f2LocA);
    const survivingEdge = await createEdge(app, a, f2LocA, f2LocB);

    const del = await request(app).delete(`/api/floors/${floor1}`).set('Cookie', a.cookie);
    expect(del.status).toBe(204);

    const remainingLocs = await request(app)
      .get(`/api/locations/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(remainingLocs.body.locations.map((l) => l.id).sort()).toEqual([f2LocA, f2LocB].sort());

    const remainingEdges = await request(app)
      .get(`/api/edges/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(remainingEdges.body.edges.map((e) => e.id)).toEqual([survivingEdge]);
  });

  test('Deleting a location removes edges and mappings that reference it', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Loc Cascade', 'loc-cascade@test.io');

    const venue = await createVenue(app, a, 'Venue');
    const floor = await createFloor(app, a, venue);
    const loc1 = await createLocation(app, a, floor, 'A');
    const loc2 = await createLocation(app, a, floor, 'B', 0.4, 0.4);
    await createEdge(app, a, loc1, loc2);
    await createMapping(app, a, venue, 'doomed', loc1);

    const del = await request(app).delete(`/api/locations/${loc1}`).set('Cookie', a.cookie);
    expect(del.status).toBe(204);

    const edges = await request(app)
      .get(`/api/edges/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(edges.body.edges).toEqual([]);

    const mappings = await request(app)
      .get(`/api/mappings/by-venue/${venue}`)
      .set('Cookie', a.cookie);
    expect(mappings.body.mappings).toEqual([]);
  });
});
