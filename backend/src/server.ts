import { ENV } from './config/env';
import app from './app';
import { closeDatabase, connectDatabase } from './config/db';
import { logger } from './services/logger';

async function start() {
  try {
    await connectDatabase();
    const httpServer = app.listen(ENV.port, '0.0.0.0', () => {
      logger.info(`VyapaarFlow API listening on http://localhost:${ENV.port}`, {
        env: ENV.nodeEnv
      });
    });

    const shutdown = () => {
      httpServer.close(() => {
        closeDatabase().finally(() => process.exit(0));
      });
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (err: any) {
    logger.error('Failed to start VyapaarFlow backend', err);
    process.exit(1);
  }
}

if (!ENV.isTest) {
  start();
}
