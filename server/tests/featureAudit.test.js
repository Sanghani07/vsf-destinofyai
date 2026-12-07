import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { QueryLog } from '../src/models/QueryLog.js';
import {
  createEdge,
  createFloor,
  createLocation,
  createMapping,
  createVenue,
  fetchLatestOtp,
  loginSuperAdmin,
  registerAdmin,
} from './helpers.js';

// Feature audit — covers the features the original suite doesn't touch.
// Every assertion describes the CORRECT behaviour, so a failure here is a
// real defect, not a flaky test.

function cookieMap(setCookie) {
  const out = {};
  for (const c of setCookie ?? []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = pair.slice(i + 1);
  }
  return out;
}
const asHeader = (m) => Object.entries(m).map(([k, v]) => `${k}=${v}`).join('; ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(app, email, password) {
  const s1 = await request(app).post('/api/auth/login').send({ email, password });
  if (s1.status !== 200) return { status: s1.status, body: s1.body };
  const otp = await fetchLatestOtp(email, 'login');
  const s2 = await request(app).post('/api/auth/login/verify').send({ email, otp });
  return { status: s2.status, body: s2.body, cookies: cookieMap(s2.headers['set-cookie']) };
}

describe('Session lifecycle', () => {
  test('refresh rotates the token and rejects reuse of the old refresh token', async () => {
    const app = createApp();
    await registerAdmin(app, 'Refresh Hosp', 'refresh@test.io');
    const { cookies } = await login(app, 'refresh@test.io', 'StrongPass1');

    const onlyRefresh = `destinofy_refresh=${cookies.destinofy_refresh}`;
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', onlyRefresh);
    expect(r1.status).toBe(200);

    const r2 = await request(app).post('/api/auth/refresh').set('Cookie', onlyRefresh);
    expect(r2.status).toBe(401);
  });

  test('logout works (clears cookies) even when the access token is missing/expired', async () => {
    const app = createApp();
    await registerAdmin(app, 'Logout Hosp', 'logout@test.io');
    const { cookies } = await login(app, 'logout@test.io', 'StrongPass1');

    const res = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `destinofy_refresh=${cookies.destinofy_refresh}`);
    expect(res.status).toBe(200);
  });

  test('change-password: wrong current is refused; new password works; old one stops working', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'ChangePw Hosp', 'changepw@test.io');

    const bad = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', a.cookie)
      .send({ currentPassword: 'WrongPass1', newPassword: 'NewStrong1' });
    expect(bad.status).toBe(401);

    const weak = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', a.cookie)
      .send({ currentPassword: 'StrongPass1', newPassword: 'weak' });
    expect(weak.status).toBe(400);

    const ok = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', a.cookie)
      .send({ currentPassword: 'StrongPass1', newPassword: 'NewStrong1' });
    expect(ok.status).toBe(200);

    // Old cookie (old tokenVersion) is now dead.
    const stale = await request(app).get('/api/venues').set('Cookie', a.cookie);
    expect(stale.status).toBe(401);

    expect((await login(app, 'changepw@test.io', 'StrongPass1')).status).toBe(401);
    expect((await login(app, 'changepw@test.io', 'NewStrong1')).status).toBe(200);
  });

  test('password longer than 72 bytes is not silently truncated by bcrypt', async () => {
    const app = createApp();
    await registerAdmin(app, 'Long Pw Hosp', 'longpw@test.io');

    await request(app).post('/api/auth/forgot-password').send({ email: 'longpw@test.io' });
    const otp = await fetchLatestOtp('longpw@test.io', 'reset');
    const longPw = 'Aa1' + 'x'.repeat(97); // 100 chars, allowed by resetPasswordSchema
    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'longpw@test.io', otp, newPassword: longPw });
    expect(reset.status).toBe(200);

    // Only the first 72 chars — must NOT be accepted.
    const truncated = await login(app, 'longpw@test.io', longPw.slice(0, 72));
    expect(truncated.status).toBe(401);
  });
});

describe('Super-admin onboarding & operators', () => {
  test('new hospital admin must rotate temp password before using the app', async () => {
    const app = createApp();
    const sa = await loginSuperAdmin(app, 'ops-onboard@test.io');

    const created = await request(app)
      .post('/api/super-admin/tenants')
      .set('Cookie', sa.cookie)
      .send({ hospitalName: 'Onboard General', name: 'New Admin', email: 'newadmin@test.io' });
    expect(created.status).toBe(201);
    expect(created.body.tempPassword).toMatch(/^.{16}$/);

    const dup = await request(app)
      .post('/api/super-admin/tenants')
      .set('Cookie', sa.cookie)
      .send({ hospitalName: 'Dup', name: 'Dup Admin', email: 'newadmin@test.io' });
    expect(dup.status).toBe(409);

    const bad = await request(app)
      .post('/api/super-admin/tenants')
      .set('Cookie', sa.cookie)
      .send({ hospitalName: 'X', name: 'Y', email: 'not-an-email' });
    expect(bad.status).toBe(400);

    const l = await login(app, 'newadmin@test.io', created.body.tempPassword);
    expect(l.status).toBe(200);
    const cookie = asHeader(l.cookies);

    const blocked = await request(app).get('/api/venues').set('Cookie', cookie);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await request(app)
      .post('/api/auth/change-password')
      .set('Cookie', cookie)
      .send({ currentPassword: created.body.tempPassword, newPassword: 'Rotated123' });
    expect(changed.status).toBe(200);
    const fresh = asHeader(cookieMap(changed.headers['set-cookie']));

    const allowed = await request(app).get('/api/venues').set('Cookie', fresh);
    expect(allowed.status).toBe(200);
  });

  test('suspending a tenant immediately cuts off its admins', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Suspend Me', 'suspendme@test.io');
    const sa = await loginSuperAdmin(app, 'ops-suspend@test.io');

    const off = await request(app)
      .patch(`/api/super-admin/tenants/${a.tenantId}/active`)
      .set('Cookie', sa.cookie)
      .send({ isActive: false });
    expect(off.status).toBe(200);

    const res = await request(app).get('/api/venues').set('Cookie', a.cookie);
    expect([401, 403]).toContain(res.status);
  });

  test('operators: create, list, and non-primary cannot delete', async () => {
    const app = createApp();
    const sa = await loginSuperAdmin(app, 'ops-roster@test.io');

    const created = await request(app)
      .post('/api/super-admin/admins')
      .set('Cookie', sa.cookie)
      .send({ name: 'Second Op', email: 'second-op@test.io' });
    expect(created.status).toBe(201);
    expect(created.body.tempPassword).toBeTruthy();

    const list = await request(app).get('/api/super-admin/admins').set('Cookie', sa.cookie);
    expect(list.status).toBe(200);
    expect(list.body.admins.map((x) => x.email)).toContain('second-op@test.io');

    const del = await request(app)
      .delete(`/api/super-admin/admins/${created.body.admin.id}`)
      .set('Cookie', sa.cookie);
    expect(del.status).toBe(403);

    const activity = await request(app).get('/api/super-admin/activity').set('Cookie', sa.cookie);
    expect(activity.status).toBe(200);
  });
});

describe('Hospital users & settings', () => {
  test('user management CRUD + guard rails', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Users Hosp', 'users-admin@test.io');
    const me = await request(app).get('/api/auth/me').set('Cookie', a.cookie);
    const myId = me.body.user.id;

    const weak = await request(app)
      .post('/api/users')
      .set('Cookie', a.cookie)
      .send({ email: 'staff@test.io', name: 'Staff', role: 'staff', password: 'short' });
    expect(weak.status).toBe(400);

    const created = await request(app)
      .post('/api/users')
      .set('Cookie', a.cookie)
      .send({ email: 'staff@test.io', name: 'Staff', role: 'staff', password: 'StaffPass1' });
    expect(created.status).toBe(201);

    const dup = await request(app)
      .post('/api/users')
      .set('Cookie', a.cookie)
      .send({ email: 'staff@test.io', name: 'Staff 2', role: 'staff', password: 'StaffPass1' });
    expect(dup.status).toBe(409);

    const selfDeactivate = await request(app)
      .patch(`/api/users/${myId}`)
      .set('Cookie', a.cookie)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);

    const selfDelete = await request(app).delete(`/api/users/${myId}`).set('Cookie', a.cookie);
    expect(selfDelete.status).toBe(400);

    const renamed = await request(app)
      .patch(`/api/users/${created.body.user.id}`)
      .set('Cookie', a.cookie)
      .send({ name: 'Renamed Staff' });
    expect(renamed.status).toBe(200);
    expect(renamed.body.user.name).toBe('Renamed Staff');

    const del = await request(app)
      .delete(`/api/users/${created.body.user.id}`)
      .set('Cookie', a.cookie);
    expect(del.status).toBe(204);

    const list = await request(app).get('/api/users').set('Cookie', a.cookie);
    expect(list.body.users.map((u) => u.email)).not.toContain('staff@test.io');
  });

  test('tenant settings read + rename', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Settings Hosp', 'settings@test.io');

    const get = await request(app).get('/api/tenant').set('Cookie', a.cookie);
    expect(get.status).toBe(200);
    expect(get.body.tenant.name).toBe('Settings Hosp');

    const patch = await request(app)
      .patch('/api/tenant')
      .set('Cookie', a.cookie)
      .send({ name: 'Settings Hospital Renamed' });
    expect(patch.status).toBe(200);
    expect(patch.body.tenant.name).toBe('Settings Hospital Renamed');

    const tooShort = await request(app)
      .patch('/api/tenant')
      .set('Cookie', a.cookie)
      .send({ name: 'x' });
    expect(tooShort.status).toBe(400);
  });
});

describe('QR codes, floor graph, query logs', () => {
  test('QR create → public scan → scanCount → delete', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'QR Hosp', 'qr@test.io');
    const venue = await createVenue(app, a, 'QR Venue');
    const floor = await createFloor(app, a, venue);
    const entrance = await createLocation(app, a, floor, 'Main Entrance', 0.1, 0.1);

    const qr = await request(app)
      .post('/api/qr-codes')
      .set('Cookie', a.cookie)
      .send({ locationId: entrance, label: 'Gate 1' });
    expect(qr.status).toBe(201);
    const code = qr.body.qrCode.code;

    const scan = await request(app).get(`/api/public/qr/${code}`);
    expect(scan.status).toBe(200);
    expect(scan.body.locationId).toBe(entrance);
    expect(scan.body.venueId).toBe(venue);
    expect(scan.body).not.toHaveProperty('tenantId');

    await sleep(100);
    const list = await request(app).get(`/api/qr-codes/by-venue/${venue}`).set('Cookie', a.cookie);
    expect(list.body.qrCodes[0].scanCount).toBe(1);

    expect((await request(app).get('/api/public/qr/does-not-exist')).status).toBe(404);

    const del = await request(app)
      .delete(`/api/qr-codes/${qr.body.qrCode.id}`)
      .set('Cookie', a.cookie);
    expect(del.status).toBe(204);
    expect((await request(app).get(`/api/public/qr/${code}`)).status).toBe(404);
  });

  test('public floor graph returns locations and the edges between them', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Graph Hosp', 'graph@test.io');
    const venue = await createVenue(app, a, 'Graph Venue');
    const floor = await createFloor(app, a, venue);
    const l1 = await createLocation(app, a, floor, 'A', 0.1, 0.1);
    const l2 = await createLocation(app, a, floor, 'B', 0.2, 0.2);
    await createEdge(app, a, l1, l2);

    const res = await request(app).get(`/api/public/venues/${venue}/floors/${floor}/graph`);
    expect(res.status).toBe(200);
    expect(res.body.locations).toHaveLength(2);
    expect(res.body.edges).toHaveLength(1);
  });

  test('navigation queries are logged with the patient sessionId and are searchable', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Logs Hosp', 'logs@test.io');
    const venue = await createVenue(app, a, 'Logs Venue');
    const floor = await createFloor(app, a, venue);
    const from = await createLocation(app, a, floor, 'Entrance', 0.1, 0.1);
    const to = await createLocation(app, a, floor, 'Radiology', 0.9, 0.9);
    await createEdge(app, a, from, to);
    await createMapping(app, a, venue, 'xray', to);

    const nav = await request(app)
      .post('/api/public/navigate')
      .send({ fromLocationId: from, query: 'xray', sessionId: 'sess-abc-123' });
    expect(nav.status).toBe(200);
    await sleep(150);

    const list = await request(app).get('/api/query-logs').set('Cookie', a.cookie);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);

    const regexy = await request(app)
      .get('/api/query-logs')
      .query({ search: '(xray[' })
      .set('Cookie', a.cookie);
    expect(regexy.status).toBe(200);

    const stats = await request(app).get('/api/query-logs/stats').set('Cookie', a.cookie);
    expect(stats.status).toBe(200);

    const log = await QueryLog.findOne({ query: 'xray' }).lean();
    expect(log.sessionId).toBe('sess-abc-123');
  });
});

describe('Input validation', () => {
  test('bad payloads return 400 VALIDATION_ERROR', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'Validate Hosp', 'validate@test.io');
    const venue = await createVenue(app, a, 'Validation Venue');
    const floor = await createFloor(app, a, venue);
    const l1 = await createLocation(app, a, floor, 'L1');
    const l2 = await createLocation(app, a, floor, 'L2', 0.2, 0.2);

    const cases = [
      ['post', '/api/venues', { name: 'x' }],
      ['post', `/api/venues/${venue}/floors`, { name: 'F', order: 1.5 }],
      ['post', '/api/locations', { floorId: floor, name: 'Out', x: 2, y: 0.5 }],
      ['post', '/api/locations', { floorId: floor, name: 'BadType', type: 'Nope', x: 0, y: 0 }],
      ['post', '/api/edges', { fromLocationId: l1, toLocationId: l2, distanceM: -1 }],
      ['post', '/api/edges', { fromLocationId: l1, toLocationId: l2, distanceM: 1, type: 'teleport' }],
      ['post', `/api/mappings/by-venue/${venue}`, { keyword: '', locationId: l1 }],
      ['post', '/api/qr-codes', { label: 'no location' }],
      ['post', '/api/auth/login', { email: 'nope', password: 'x' }],
      ['post', '/api/auth/login/verify', { email: 'validate@test.io', otp: '12ab' }],
    ];
    for (const [method, url, body] of cases) {
      const res = await request(app)[method](url).set('Cookie', a.cookie).send(body);
      expect({ url, body, status: res.status }).toEqual({ url, body, status: 400 });
    }

    const nav = await request(app).post('/api/public/navigate').send({ fromLocationId: l1, query: '' });
    expect(nav.status).toBe(400);
  });

  test('malformed ids in URLs return 4xx, never 500', async () => {
    const app = createApp();
    const a = await registerAdmin(app, 'BadId Hosp', 'badid@test.io');
    const sa = await loginSuperAdmin(app, 'ops-badid@test.io');

    const adminUrls = [
      ['get', '/api/venues/not-an-id'],
      ['patch', '/api/venues/not-an-id'],
      ['delete', '/api/venues/not-an-id'],
      ['get', '/api/venues/not-an-id/floors'],
      ['patch', '/api/floors/not-an-id'],
      ['delete', '/api/floors/not-an-id'],
      ['get', '/api/locations/by-floor/not-an-id'],
      ['get', '/api/locations/by-venue/not-an-id'],
      ['delete', '/api/locations/not-an-id'],
      ['get', '/api/edges/by-venue/not-an-id'],
      ['get', '/api/mappings/by-venue/not-an-id'],
      ['get', '/api/qr-codes/by-venue/not-an-id'],
      ['get', '/api/floor-plans/not-an-id'],
      ['get', '/api/floor-plans/by-floor/not-an-id'],
      ['patch', '/api/users/not-an-id'],
    ];
    const failures = [];
    for (const [m, url] of adminUrls) {
      const res = await request(app)[m](url).set('Cookie', a.cookie).send({});
      if (res.status >= 500) failures.push(`${m.toUpperCase()} ${url} → ${res.status}`);
    }
    for (const url of [
      '/api/super-admin/tenants/not-an-id',
      '/api/super-admin/tenants/not-an-id/audit-logs',
    ]) {
      const res = await request(app).get(url).set('Cookie', sa.cookie);
      if (res.status >= 500) failures.push(`GET ${url} → ${res.status}`);
    }
    for (const url of [
      '/api/public/venues/not-an-id/destinations',
      '/api/public/venues/not-an-id/floors/not-an-id/graph',
    ]) {
      const res = await request(app).get(url);
      if (res.status >= 500) failures.push(`GET ${url} → ${res.status}`);
    }
    expect(failures).toEqual([]);
  });
});

describe('Local upload endpoint', () => {
  test('requires authentication', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/floor-plans/local-upload')
      .attach('file', Buffer.from('hello'), 'probe.png');
    // clean up whatever got written
    if (res.body?.public_id) {
      fs.rmSync(path.join(process.cwd(), 'public/uploads', res.body.public_id), { force: true });
    }
    expect(res.status).toBe(401);
  });

  test('public_id cannot escape the uploads directory', async () => {
    const app = createApp();
    const escaped = path.join(process.cwd(), 'public', 'traversal_probe.txt');
    fs.rmSync(escaped, { force: true });

    await request(app)
      .post('/api/floor-plans/local-upload')
      .field('public_id', '../traversal_probe')
      .attach('file', Buffer.from('probe'), 'x.txt');

    const escapedExists = fs.existsSync(escaped);
    fs.rmSync(escaped, { force: true });
    expect(escapedExists).toBe(false);
  });
});
