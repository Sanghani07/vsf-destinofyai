const path = require('node:path');
const fs = require('node:fs');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Local MongoDB for development when no MongoDB is installed.
// Data is kept on disk in ./.mongo-data (wiredTiger), so venues, floors,
// scales, QR codes and users survive restarts. Delete that folder to start
// from an empty database.
const port = Number(process.env.MONGO_PORT || 27017);
const dbPath = process.env.MONGO_DBPATH || path.join(__dirname, '.mongo-data');

async function run() {
  fs.mkdirSync(dbPath, { recursive: true });
  console.log(`Starting local MongoDB on port ${port} (data: ${dbPath})...`);
  try {
    const mongoServer = await MongoMemoryServer.create({
      instance: {
        port,
        dbName: 'destinofy',
        ip: '127.0.0.1',
        dbPath,
        storageEngine: 'wiredTiger',
      },
    });
    console.log('Local MongoDB started successfully!');
    console.log('URI:', mongoServer.getUri());

    // Clean shutdown so wiredTiger flushes to disk.
    const stop = async () => {
      await mongoServer.stop({ doCleanup: false });
      process.exit(0);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);

    // Keep process alive
    process.stdin.resume();
  } catch (err) {
    console.error('Failed to start local MongoDB:', err);
    process.exit(1);
  }
}

run();
