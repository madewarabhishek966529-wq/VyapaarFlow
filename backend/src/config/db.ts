import mongoose from 'mongoose';

let memoryServer: { getUri: () => string; stop: () => Promise<boolean> } | null = null;

export async function connectDatabase(): Promise<string> {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection.host || 'connected';
  }

  mongoose.set('strictQuery', false);
  const configuredUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/vyapaarflow';

  // In test mode, always use isolated in-memory MongoDB so tests never touch local data
  if (process.env.NODE_ENV !== 'test') {
    try {
      const conn = await mongoose.connect(configuredUri, { serverSelectionTimeoutMS: 2500 });
      console.log(`[DB] Connected to MongoDB at ${conn.connection.host}:${conn.connection.port}`);
      return configuredUri;
    } catch {
      console.log('[DB] External MongoDB unavailable — starting in-memory MongoDB...');
    }
  }

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
  const memUri = memoryServer.getUri();
  await mongoose.connect(memUri);
  console.log(`[DB] Connected to in-memory MongoDB at ${memUri}`);
  return memUri;
}

export async function closeDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
