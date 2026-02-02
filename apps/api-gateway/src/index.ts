import { serve } from '@hono/node-server';
import { createLogger } from '@pipeline/logger';
import { app } from './server.js';
import { closePool } from '@pipeline/db';
import { closeRedis } from './middleware/rate-limit.js';
import { closePubSub } from './services/sync-service.js';

const logger = createLogger({ service: 'api-gateway' });
const port = parseInt(process.env.PORT || '8080', 10);

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    logger.info({ port: info.port }, 'API Gateway started');
  }
);

async function gracefulShutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');

  server.close(async () => {
    logger.info('HTTP server closed');

    try {
      await Promise.all([closePool(), closeRedis(), closePubSub()]);
      logger.info('All connections closed');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
