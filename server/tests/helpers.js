import { expect } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { SuperAdmin } from '../src/models/SuperAdmin.js';
import { OtpRequest } from '../src/models/OtpRequest.js';
import { registerAdmin as registerAdminService } from '../src/services/auth/authService.js';

function joinCookies(raw) {
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((c) => c.split(';')[0]).join('; ');
}

// Read the most recent OTP straight from the test DB — the real endpoint
// emails it (jsonTransport in dev) and never returns it in the response.
export async function fetchLatestOtp(email, purpose) {
  const record = await OtpRequest.findOne({ email, purpose })
    .sort({ createdAt: -1 })
    .lean();
  if (!record) throw new Error(`No OTP issued for ${email}/${purpose}`);
  return record.otp;
}

// Seeds a hospital + admin via the service (public registration was
// removed). Then signs in through the real two-step login flow so the
// test gets real session cookies — step 1 sends an OTP, step 2 verifies
// it. The OTP is read straight from the in-memory test DB.
export async function registerAdmin(app, hospitalName, email, password = 'StrongPass1') {
  await registerAdminService({
    hospitalName,
    name: 'Admin ' + hospitalName,
    email,
    password,
  });

  const step1 = await request(app)
    .post('/api/auth/login')
    .send({ email, password });
  expect(step1.status).toBe(200);
  expect(step1.body.requiresOtp).toBe(true);

  const otp = await fetchLatestOtp(email, 'login');

  const step2 = await request(app)
    .post('/api/auth/login/verify')
    .send({ email, otp });
  expect(step2.status).toBe(200);

  return {
    cookie: joinCookies(step2.headers['set-cookie']),
    tenantId: step2.body.tenant.id,
    email,
  };
}

export async function createVenue(app, auth, name) {
  const res = await request(app)
    .post('/api/venues')
    .set('Cookie', auth.cookie)
    .send({ name, address: '', entryPoints: [] });
  expect(res.status).toBe(201);
  return res.body.venue.id;
}

export async function createFloor(app, auth, venueId, name = 'Ground', order = 0) {
  const res = await request(app)
    .post(`/api/venues/${venueId}/floors`)
    .set('Cookie', auth.cookie)
    .send({ name, order, status: 'active' });
  expect(res.status).toBe(201);
  return res.body.floor.id;
}

export async function createLocation(app, auth, floorId, name = 'Room 101', x = 0.5, y = 0.5) {
  const res = await request(app)
    .post('/api/locations')
    .set('Cookie', auth.cookie)
    .send({ floorId, name, type: 'Room', x, y, aliases: [] });
  expect(res.status).toBe(201);
  return res.body.location.id;
}

export async function createEdge(app, auth, fromLocationId, toLocationId) {
  const res = await request(app)
    .post('/api/edges')
    .set('Cookie', auth.cookie)
    .send({
      fromLocationId,
      toLocationId,
      type: 'walk',
      distanceM: 5,
      accessible: true,
      bidirectional: true,
    });
  expect(res.status).toBe(201);
  return res.body.edge.id;
}

export async function createMapping(app, auth, venueId, keyword, locationId) {
  const res = await request(app)
    .post(`/api/mappings/by-venue/${venueId}`)
    .set('Cookie', auth.cookie)
    .send({ keyword, locationId, type: 'Department' });
  expect(res.status).toBe(201);
  return res.body.mapping.id;
}

// Inserts a SuperAdmin record with a hashed password and signs in via
// the public super-admin two-step login flow. Returns a replay-safe cookie.
export async function loginSuperAdmin(
  app,
  email = 'op@destinofy.test',
  password = 'OperatorPass1',
) {
  await SuperAdmin.deleteOne({ email });
  const passwordHash = await bcrypt.hash(password, 4);
  await SuperAdmin.create({ email, passwordHash, name: 'Operator', isActive: true });

  const step1 = await request(app)
    .post('/api/auth/login')
    .send({ email, password });
  expect(step1.status).toBe(200);
  expect(step1.body.requiresOtp).toBe(true);

  const otp = await fetchLatestOtp(email, 'login');

  const step2 = await request(app)
    .post('/api/auth/login/verify')
    .send({ email, otp });
  expect(step2.status).toBe(200);
  expect(step2.body.kind).toBe('super_admin');
  return { cookie: joinCookies(step2.headers['set-cookie']), email };
}
