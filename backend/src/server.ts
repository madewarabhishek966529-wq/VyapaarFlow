import dotenv from 'dotenv';
dotenv.config();

import app from './app';
import { closeDatabase, connectDatabase } from './config/db';
import { ensureSeededStore } from './services/seed';

const PORT = Number(process.env.PORT) || 5000;

async function start() {
  try {
    await connectDatabase();
    await ensureSeededStore();
    const httpServer = app.listen(PORT, () => {
      console.log(`VyapaarFlow API listening on http://localhost:${PORT}`);
    });

    const shutdown = () => {
      httpServer.close(() => {
        closeDatabase().finally(() => process.exit(0));
      });
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (err: any) {
    console.error('Failed to start VyapaarFlow backend:', err.message);
    process.exit(1);
  }
}

if (process.env.NODE_ENV !== 'test') {
  start();
}
