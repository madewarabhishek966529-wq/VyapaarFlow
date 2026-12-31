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
      if (ENV.isProd) {
        throw new Error('Production MongoDB connection failed. Refusing to fall back to in-memory DB.');
      }
      logger.warn('External MongoDB unavailable; starting in-memory MongoDB for local development');
    }
  }

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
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
