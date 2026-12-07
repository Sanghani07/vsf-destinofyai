import mongoose from 'mongoose';
import { NavigationEdge } from '../src/models/NavigationEdge.js';

async function main() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect('mongodb://localhost:27017/destinofy');
  console.log('Connected.');

  const tenantId = new mongoose.Types.ObjectId('6a5c6427b0828126b3d1d310');
  const venueId = new mongoose.Types.ObjectId('6a5c687aeb7a81af2c1fba06');

  const edges = [
    {
      tenantId,
      venueId,
      fromLocationId: new mongoose.Types.ObjectId('6a5c6b4a4f7b34df478fae19'), // yo
      toLocationId: new mongoose.Types.ObjectId('6a5c6b2e4f7b34df478fad3d'), // Junction
      type: 'walk',
      distanceM: 1.0,
      direction: 'straight',
      accessible: true,
      bidirectional: true
    },
    {
      tenantId,
      venueId,
      fromLocationId: new mongoose.Types.ObjectId('6a5c7f64114fc962aca589ed'), // Da
      toLocationId: new mongoose.Types.ObjectId('6a5c6b314f7b34df478fad8b'), // Junction
      type: 'walk',
      distanceM: 2.85,
      direction: 'straight',
      accessible: true,
      bidirectional: true
    },
    {
      tenantId,
      venueId,
      fromLocationId: new mongoose.Types.ObjectId('6a5c8162114fc962aca58b79'), // Da
      toLocationId: new mongoose.Types.ObjectId('6a5c6b2f4f7b34df478fad57'), // Junction
      type: 'walk',
      distanceM: 2.45,
      direction: 'straight',
      accessible: true,
      bidirectional: true
    }
  ];

  console.log('Inserting edges...');
  for (const edge of edges) {
    const exists = await NavigationEdge.findOne({
      tenantId: edge.tenantId,
      venueId: edge.venueId,
      fromLocationId: edge.fromLocationId,
      toLocationId: edge.toLocationId
    });

    if (exists) {
      console.log(`Edge between ${edge.fromLocationId} and ${edge.toLocationId} already exists. Skipping.`);
    } else {
      await NavigationEdge.create(edge);
      console.log(`Edge created between ${edge.fromLocationId} and ${edge.toLocationId}.`);
    }
  }

  await mongoose.disconnect();
  console.log('Disconnected from MongoDB. Done.');
}

main().catch(err => {
  console.error('Error connecting locations:', err);
  process.exit(1);
});
