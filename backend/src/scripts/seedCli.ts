import { connectDatabase, closeDatabase } from '../config/db';
import { ensureSeededStore } from '../services/seed';

async function run() {
  await connectDatabase();
  const storeId = await ensureSeededStore();
  console.log(`VyapaarFlow store ready: ${storeId}`);
  await closeDatabase();
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
