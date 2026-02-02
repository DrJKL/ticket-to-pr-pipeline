import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import { createLogger } from '@pipeline/logger';
import { handleDLQMessage, type DLQMessage } from './handler.js';

const logger = createLogger({ service: 'retry-worker' });
const app = new Hono();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err: Error) => {
  logger.error({ err }, 'Unexpected database pool error');
});

interface PubSubPushMessage {
  message: {
    data: string;
    messageId: string;
    publishTime: string;
  };
  subscription: string;
}

app.get('/health', async (c) => {
  try {
    await pool.query('SELECT 1');
    return c.json({ status: 'healthy', database: 'connected' });
  } catch (error) {
    logger.error({ err: error }, 'Health check failed');
    return c.json({ status: 'unhealthy', database: 'disconnected' }, 503);
  }
});

app.post('/', async (c) => {
  try {
    const body = await c.req.json<PubSubPushMessage>();
    const data = Buffer.from(body.message.data, 'base64').toString('utf-8');
    const message: DLQMessage = JSON.parse(data);

    logger.info({ messageId: body.message.messageId }, 'Received DLQ message');

    await handleDLQMessage(pool, message);

    return c.json({ status: 'ok' });
  } catch (error) {
    logger.error({ err: error }, 'Error processing message');
    return c.json({ error: 'Failed to process message' }, 500);
  }
});

const port = parseInt(process.env.PORT ?? '8080', 10);

const server = serve({
  fetch: app.fetch,
  port,
});

logger.info({ port }, 'Retry worker started');

async function shutdown() {
  logger.info('Shutting down');
  server.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { handleDLQMessage } from './handler.js';
export type { DLQMessage } from './handler.js';
