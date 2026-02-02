import { serve } from '@hono/node-server';
import { app } from './server.js';
import { closePool } from '@pipeline/db';
import { closeRedis } from './middleware/rate-limit.js';
import { closePubSub } from './services/sync-service.js';

const port = parseInt(process.env.PORT || '8080', 10);

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`API Gateway listening on port ${info.port}`);
  }
);

async function gracefulShutdown(signal: string) {
  console.log(`Received ${signal}, shutting down gracefully...`);

  server.close(async () => {
    console.log('HTTP server closed');

    try {
      await Promise.all([closePool(), closeRedis(), closePubSub()]);
      console.log('All connections closed');
      process.exit(0);
    } catch (err) {
      console.error('Error during shutdown:', err);
      process.exit(1);
    }
  });

  setTimeout(() => {
    console.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
