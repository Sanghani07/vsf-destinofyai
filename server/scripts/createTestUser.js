import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';
import { Tenant } from '../src/models/Tenant.js';
import { User } from '../src/models/User.js';

async function main() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  console.log('Connected.');

  const tenantSlug = 'test-hospital';
  let tenant = await Tenant.findOne({ slug: tenantSlug });
  if (!tenant) {
    console.log(`Creating tenant "Test Hospital"...`);
    tenant = await Tenant.create({
      name: 'Test Hospital',
      slug: tenantSlug,
      isActive: true,
    });
  } else {
    console.log(`Found existing tenant "Test Hospital".`);
  }

  const email = 'dakshdubey1007@gmail.com';
  const password = '@nImesh12';
  const passwordHash = await bcrypt.hash(password, 12);

  let user = await User.findOne({ email, tenantId: tenant._id });
  if (user) {
    console.log(`User ${email} already exists. Updating password...`);
    user.passwordHash = passwordHash;
    user.isActive = true;
    user.forcePasswordChange = false;
    await user.save();
    console.log('Password updated successfully.');
  } else {
    console.log(`Creating user ${email}...`);
    user = await User.create({
      tenantId: tenant._id,
      email,
      passwordHash,
      name: 'Daksh Dubey',
      role: 'admin',
      isActive: true,
      forcePasswordChange: false,
    });
    console.log('User created successfully.');
  }

  console.log('\n--- User Details ---');
  console.log(`Tenant Name: ${tenant.name}`);
  console.log(`Tenant Slug: ${tenant.slug}`);
  console.log(`Email: ${user.email}`);
  console.log(`Password: ${password}`);

  await mongoose.disconnect();
  console.log('Disconnected from MongoDB.');
}

main().catch((err) => {
  console.error('Error creating user:', err);
  process.exit(1);
});
