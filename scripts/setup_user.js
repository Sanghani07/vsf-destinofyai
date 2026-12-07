import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/destinofy';

async function main() {
  console.log('Connecting to MongoDB at:', MONGODB_URI);
  await mongoose.connect(MONGODB_URI);

  const db = mongoose.connection.db;

  const tenantsColl = db.collection('tenants');
  const usersColl = db.collection('users');
  const superAdminsColl = db.collection('superAdmins');

  const email = 'dakshdubey1007@gmail.com';
  const plainPassword = '@nImesh12';
  const passwordHash = await bcrypt.hash(plainPassword, 12);

  // Check if tenant "E-Hospital" or similar exists
  let tenant = await tenantsColl.findOne({ $or: [{ slug: 'e-hospital' }, { name: /e-hospital|e hospital/i }] });

  if (!tenant) {
    console.log('Creating E-Hospital tenant...');
    const res = await tenantsColl.insertOne({
      name: 'E-Hospital',
      slug: 'e-hospital',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    tenant = await tenantsColl.findOne({ _id: res.insertedId });
  }

  console.log('Tenant found/created:', tenant._id, tenant.name);

  // Upsert user in users collection
  const existingUser = await usersColl.findOne({ email });
  if (existingUser) {
    console.log('Updating existing user password and tenant...');
    await usersColl.updateOne(
      { _id: existingUser._id },
      {
        $set: {
          tenantId: tenant._id,
          passwordHash,
          name: 'Daksh Dubey',
          role: 'admin',
          isActive: true,
          forcePasswordChange: false,
          tokenVersion: (existingUser.tokenVersion || 0) + 1,
          updatedAt: new Date()
        }
      }
    );
    console.log('User updated successfully.');
  } else {
    console.log('Creating new user...');
    await usersColl.insertOne({
      tenantId: tenant._id,
      email,
      passwordHash,
      name: 'Daksh Dubey',
      role: 'admin',
      isActive: true,
      forcePasswordChange: false,
      tokenVersion: 0,
      failedLoginCount: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('User created successfully.');
  }

  // Also check SuperAdmin just in case
  const existingSa = await superAdminsColl.findOne({ email });
  if (existingSa) {
    await superAdminsColl.updateOne(
      { _id: existingSa._id },
      { $set: { passwordHash, forcePasswordChange: false } }
    );
    console.log('Updated SuperAdmin with same email/password as well.');
  }

  await mongoose.disconnect();
  console.log('Done!');
}

main().catch(err => {
  console.error('Error setting up user:', err);
  process.exit(1);
});
