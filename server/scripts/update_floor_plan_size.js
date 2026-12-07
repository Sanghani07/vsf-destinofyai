import mongoose from 'mongoose';

async function main() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect('mongodb://localhost:27017/destinofy');
  console.log('Connected.');

  const FloorPlan = mongoose.model('FloorPlan', new mongoose.Schema({}, { strict: false }), 'floorPlans');

  const floorId = new mongoose.Types.ObjectId('6a5c6890eb7a81af2c1fba14');
  
  console.log('Updating FloorPlan widthMeters to 50...');
  const result = await FloorPlan.updateOne(
    { floorId },
    { $set: { widthMeters: 50 } }
  );

  console.log(`Updated successfully:`, result);

  await mongoose.disconnect();
  console.log('Disconnected. Done.');
}

main().catch(err => {
  console.error('Error updating floor plan:', err);
  process.exit(1);
});
