import { describe, expect, test, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { SuperAdmin } from '../src/models/SuperAdmin.js';
import { Tenant } from '../src/models/Tenant.js';
import { OtpRequest } from '../src/models/OtpRequest.js';
import { fetchLatestOtp, registerAdmin } from './helpers.js';

// Reset per-test so attempt counts and rate-limit rows don't leak.
beforeEach(async () => {
  const db = mongoose.connection;
  await Promise.all(
    Object.values(db.collections).map((c) => c.deleteMany({})),
  );
});

describe('Public registration is closed', () => {
  test('POST /api/auth/admin/register no longer exists', async () => {
    const app = createApp();
    const res = await request(app).post('/api/auth/admin/register').send({
      hospitalName: 'Spam Hospital',
      name: 'Bot',
      email: 'bot@test.io',
      password: 'StrongPass1',
      otp: '000000',
    });
    expect(res.status).toBe(404);
  });

  test('send-otp only accepts purpose=reset', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/auth/send-otp')
      .send({ email: 'someone@test.io', purpose: 'signup' });
    expect(res.status).toBe(400);
  });
});

describe('Reset OTP', () => {
  test('Wrong code 5 times forces a new request', async () => {
    const app = createApp();
    const email = 'wrong-many@test.io';
    await registerAdmin(app, 'Wrong Hospital', email);

    await request(app).post('/api/auth/forgot-password').send({ email });
    const realOtp = await fetchLatestOtp(email, 'reset');

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post('/api/auth/reset-password').send({
        email,
        otp: '000000',
        newPassword: 'BrandNewPass1',
      });
      expect(res.status).toBe(400);
    }

    // After 5 wrong attempts the record is wiped — the real code now fails too.
    const finalRes = await request(app).post('/api/auth/reset-password').send({
      email,
      otp: realOtp,
      newPassword: 'BrandNewPass1',
    });
    expect(finalRes.status).toBe(400);
    expect(finalRes.body.error.message).toMatch(/no active code|request a new/i);
  });

  test('Expired OTP is rejected', async () => {
    const app = createApp();
    const email = 'expired@test.io';
    await registerAdmin(app, 'Expired Hospital', email);

    await request(app).post('/api/auth/forgot-password').send({ email });
    const otp = await fetchLatestOtp(email, 'reset');

    await OtpRequest.updateOne(
      { email, purpose: 'reset' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const res = await request(app).post('/api/auth/reset-password').send({
      email,
      otp,
      newPassword: 'BrandNewPass1',
    });
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/expired/i);
  });

  test('Rate limit: 4th reset-OTP send for the same email inside 15 min is blocked', async () => {
    const app = createApp();
    const email = 'too-many-sends@test.io';
    await registerAdmin(app, 'Spammy Hospital', email);

    for (let i = 0; i < 3; i += 1) {
      const ok = await request(app)
        .post('/api/auth/send-otp')
        .send({ email, purpose: 'reset' });
      expect(ok.status).toBe(200);
    }
    const blocked = await request(app)
      .post('/api/auth/send-otp')
      .send({ email, purpose: 'reset' });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/too many/i);
  });
});

describe('Forgot password', () => {
  test('Returns ok for an unknown email but does NOT create an OTP', async () => {
    const app = createApp();
    const email = 'ghost@test.io';

    const res = await request(app).post('/api/auth/forgot-password').send({ email });
    expect(res.status).toBe(200);

    const count = await OtpRequest.countDocuments({ email, purpose: 'reset' });
    expect(count).toBe(0);
  });

  test('Issues a reset OTP for an existing account and completes the reset', async () => {
    const app = createApp();
    const email = 'real-user@test.io';

    await registerAdmin(app, 'Real Hospital', email);

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(200);

    const otp = await fetchLatestOtp(email, 'reset');

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ email, otp, newPassword: 'BrandNewPass1' });
    expect(reset.status).toBe(200);

    const oldLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'StrongPass1',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'BrandNewPass1',
    });
    expect(newLogin.status).toBe(200);
  });

  test('Super-admin can reset their password via forgot-password', async () => {
    const app = createApp();
    const email = 'sa-reset@test.io';
    const passwordHash = await bcrypt.hash('OldOpsPass1', 4);
    await SuperAdmin.create({ email, passwordHash, name: 'Ops', isActive: true });

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(200);

    // OTP must have been issued — proves the lookup found the SA in the
    // SuperAdmin collection, not just the User collection.
    const otp = await fetchLatestOtp(email, 'reset');

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ email, otp, newPassword: 'NewOpsPass1' });
    expect(reset.status).toBe(200);
    expect(reset.body.kind).toBe('super_admin');

    // Old password is dead.
    const oldLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'OldOpsPass1',
    });
    expect(oldLogin.status).toBe(401);

    // New password works.
    const newLogin = await request(app).post('/api/auth/login').send({
      email,
      password: 'NewOpsPass1',
    });
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.requiresOtp).toBe(true);
  });
});

describe('Login lockout', () => {
  async function seedUser(email, password) {
    const tenant = await Tenant.create({ name: 'Lock Hospital', slug: `lock-${Date.now()}` });
    const passwordHash = await bcrypt.hash(password, 4);
    await User.create({
      tenantId: tenant._id,
      email,
      passwordHash,
      name: 'Lock Admin',
      role: 'admin',
      isActive: true,
    });
  }

  test('5 wrong passwords locks the account; correct password is then refused with 423', async () => {
    const app = createApp();
    const email = 'lockme@test.io';
    await seedUser(email, 'StrongPass1');

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'WrongPass1' });
      expect(res.status).toBe(401);
    }

    const locked = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'StrongPass1' });
    expect(locked.status).toBe(423);
    expect(locked.body.error.message).toMatch(/locked|try again/i);
  });

  test('Successful login resets the failed-attempt counter', async () => {
    const app = createApp();
    const email = 'recover@test.io';
    await seedUser(email, 'StrongPass1');

    for (let i = 0; i < 3; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email, password: 'WrongPass1' });
    }

    const good = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'StrongPass1' });
    expect(good.status).toBe(200);

    const user = await User.findOne({ email }).select('+failedLoginCount +lockedUntil').lean();
    expect(user.failedLoginCount).toBe(0);
    expect(user.lockedUntil).toBeFalsy();
  });
});
