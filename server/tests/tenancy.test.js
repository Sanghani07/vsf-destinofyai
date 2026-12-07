import { describe, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createVenue, registerAdmin } from './helpers.js';

describe('Cross-tenant isolation', () => {
  test('Tenant A admin cannot read, update, or delete Tenant B venues', async () => {
    const app = createApp();

    const a = await registerAdmin(app, 'Hospital A', 'admin-a@test.io');
    const b = await registerAdmin(app, 'Hospital B', 'admin-b@test.io');

    const venueA = await createVenue(app, a, 'Venue A');
    const venueB = await createVenue(app, b, 'Venue B');

    const listA = await request(app).get('/api/venues').set('Cookie', a.cookie);
    expect(listA.status).toBe(200);
    expect(listA.body.venues.map((v) => v.id)).toEqual([venueA]);

    const peek = await request(app).get(`/api/venues/${venueB}`).set('Cookie', a.cookie);
    expect(peek.status).toBe(404);

    const patch = await request(app)
      .patch(`/api/venues/${venueB}`)
      .set('Cookie', a.cookie)
      .send({ name: 'pwned' });
    expect(patch.status).toBe(404);

    const del = await request(app).delete(`/api/venues/${venueB}`).set('Cookie', a.cookie);
    expect(del.status).toBe(404);

    const reread = await request(app).get(`/api/venues/${venueB}`).set('Cookie', b.cookie);
    expect(reread.status).toBe(200);
    expect(reread.body.venue.name).toBe('Venue B');
  });

  test('Tenant A admin cannot create or list floors under Tenant B venues', async () => {
    const app = createApp();

    const a = await registerAdmin(app, 'Hospital A2', 'admin-a2@test.io');
    const b = await registerAdmin(app, 'Hospital B2', 'admin-b2@test.io');

    const venueA = await createVenue(app, a, 'Venue A2');
    const venueB = await createVenue(app, b, 'Venue B2');

    const ownFloor = await request(app)
      .post(`/api/venues/${venueA}/floors`)
      .set('Cookie', a.cookie)
      .send({ name: 'Ground', order: 0, status: 'active' });
    expect(ownFloor.status).toBe(201);

    const peekFloors = await request(app)
      .get(`/api/venues/${venueB}/floors`)
      .set('Cookie', a.cookie);
    expect(peekFloors.status).toBe(404);

    const tryCreate = await request(app)
      .post(`/api/venues/${venueB}/floors`)
      .set('Cookie', a.cookie)
      .send({ name: 'sneaky', order: 99, status: 'active' });
    expect(tryCreate.status).toBe(404);
  });

  test('Unauthenticated requests are rejected', async () => {
    const app = createApp();
    const res = await request(app).get('/api/venues');
    expect(res.status).toBe(401);
  });
});
