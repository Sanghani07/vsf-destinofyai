import { describe, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createVenue, loginSuperAdmin, registerAdmin } from './helpers.js';

describe('Super-admin access', () => {
  test('regular admin cannot reach super-admin routes', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Hospital A', 'a@test.io');

    const res = await request(app).get('/api/super-admin/tenants').set('Cookie', a.cookie);
    expect(res.status).toBe(403);
  });

  test('unauthenticated requests are rejected', async () => {
    const app = createApp();
    const res = await request(app).get('/api/super-admin/tenants');
    expect(res.status).toBe(401);
  });

  test('super-admin lists every tenant with stats', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Hospital A', 'a-list@test.io');
    const b = await registerAdmin(app, 'Hospital B', 'b-list@test.io');
    await createVenue(app, a, 'Venue A1');
    await createVenue(app, a, 'Venue A2');
    await createVenue(app, b, 'Venue B1');

    const op = await loginSuperAdmin(app, 'list-op@test.io');
    const res = await request(app).get('/api/super-admin/tenants').set('Cookie', op.cookie);
    expect(res.status).toBe(200);

    const tenants = res.body.tenants;
    const byId = new Map(tenants.map((t) => [t.id, t]));
    expect(byId.get(a.tenantId)?.stats.venueCount).toBe(2);
    expect(byId.get(b.tenantId)?.stats.venueCount).toBe(1);
    expect(byId.get(a.tenantId)?.stats.userCount).toBe(1);
  });

  test('super-admin can suspend and reactivate a tenant', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Hospital S', 's-tenant@test.io');
    const op = await loginSuperAdmin(app, 'suspend-op@test.io');

    const suspend = await request(app)
      .patch(`/api/super-admin/tenants/${a.tenantId}/active`)
      .set('Cookie', op.cookie)
      .send({ isActive: false });
    expect(suspend.status).toBe(200);
    expect(suspend.body.tenant.isActive).toBe(false);

    // Suspending bumps every tenant admin's tokenVersion, so their live
    // session is invalidated immediately — requireAuth rejects with 401.
    const meAfterSuspend = await request(app).get('/api/auth/me').set('Cookie', a.cookie);
    expect(meAfterSuspend.status).toBe(401);

    const activate = await request(app)
      .patch(`/api/super-admin/tenants/${a.tenantId}/active`)
      .set('Cookie', op.cookie)
      .send({ isActive: true });
    expect(activate.status).toBe(200);
    expect(activate.body.tenant.isActive).toBe(true);
  });
});
