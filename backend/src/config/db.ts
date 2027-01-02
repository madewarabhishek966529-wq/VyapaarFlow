import fs from 'fs';
import mongoose from 'mongoose';
import { ENV } from './env';
import { logger } from '../services/logger';

let memoryServer: { getUri: () => string; stop: () => Promise<boolean> } | null = null;

export async function connectDatabase(): Promise<string> {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection.host || 'connected';
  }

  mongoose.set('strictQuery', false);

  if (!ENV.isTest) {
    try {
      const conn = await mongoose.connect(ENV.mongodbUri, { serverSelectionTimeoutMS: 2500 });
      logger.info('Connected to external MongoDB', {
        host: conn.connection.host,
        port: conn.connection.port
      });
      return ENV.mongodbUri;
    } catch {
      if (!ENV.allowEmbeddedDb) {
        throw new Error('Production MongoDB connection failed. Refusing to fall back to in-memory DB.');
      }
      logger.warn('External MongoDB unavailable; starting embedded MongoDB for local app');
    }
  }

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY?.trim() || undefined;
  const binaryOpts = systemBinary ? { binary: { systemBinary } } : {};

  // Persist local desktop app data on disk when VYAPAAR_DATA_DIR is provided
  if (!ENV.isTest && ENV.localDbPath) {
    try {
      fs.mkdirSync(ENV.localDbPath, { recursive: true });
      memoryServer = await MongoMemoryServer.create({
        ...binaryOpts,
        instance: {
          dbPath: ENV.localDbPath,
          storageEngine: 'wiredTiger'
        }
      });
      const persistedUri = memoryServer.getUri();
      await mongoose.connect(persistedUri);
      logger.info('Connected to persistent local MongoDB', { dbPath: ENV.localDbPath });
      return persistedUri;
    } catch (err) {
      logger.warn('Persistent local MongoDB failed; falling back to ephemeral in-memory DB', {
        reason: err instanceof Error ? err.message : String(err)
      });
    }
  }

  memoryServer = await MongoMemoryServer.create(binaryOpts);
  const memUri = memoryServer.getUri();
  await mongoose.connect(memUri);
  logger.info('Connected to in-memory MongoDB', { uri: memUri });
  return memUri;
}

export async function closeDatabase(): Promise<void> {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
