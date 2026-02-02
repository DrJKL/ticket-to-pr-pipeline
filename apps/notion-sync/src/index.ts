import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { createLogger } from '@pipeline/logger';
import { handleNotionSync, type SyncMessage } from './handler.js';

const logger = createLogger({ service: 'notion-sync' });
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

const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');

redis.on('error', (err: Error) => {
  logger.error({ err }, 'Redis connection error');
});

app.get('/health', async (c) => {
  const checks: { db: boolean; redis: boolean } = {
    db: false,
    redis: false,
  };

  try {
    await pool.query('SELECT 1');
    checks.db = true;
  } catch (err) {
    logger.error({ err }, 'Database health check failed');
  }

  try {
    await redis.ping();
    checks.redis = true;
  } catch (err) {
    logger.error({ err }, 'Redis health check failed');
  }

  const healthy = checks.db && checks.redis;

  return c.json(
    {
      status: healthy ? 'healthy' : 'unhealthy',
      checks,
    },
    healthy ? 200 : 503
  );
});

interface PubSubMessage {
  message: {
    data: string;
    messageId: string;
    publishTime: string;
  };
  subscription: string;
}

app.post('/', async (c) => {
  try {
    const body = await c.req.json<PubSubMessage>();

    if (!body.message?.data) {
      return c.json({ error: 'Invalid Pub/Sub message format' }, 400);
    }

    const decodedData = Buffer.from(body.message.data, 'base64').toString('utf-8');
    const message: SyncMessage = JSON.parse(decodedData);

    logger.info({ action: message.action, ticketId: message.ticketId }, 'Processing sync request');

    const result = await handleNotionSync(pool, redis, message);

    if (result.success) {
      return c.json({ status: 'ok' }, 200);
    } else {
      logger.error({ error: result.error, ticketId: message.ticketId }, 'Sync failed');
      return c.json({ status: 'ok' }, 200);
    }
  } catch (error) {
    logger.error({ err: error }, 'Error processing Pub/Sub message');
    return c.json({ error: 'Internal server error' }, 500);
  }
});

const port = parseInt(process.env.PORT ?? '8080', 10);

const server = serve({
  fetch: app.fetch,
  port,
});

logger.info({ port }, 'Notion-sync worker started');

async function shutdown() {
  logger.info('Shutting down gracefully');

  server.close(() => {
    logger.info('HTTP server closed');
  });

  await redis.quit();
  logger.info('Redis connection closed');

  await pool.end();
  logger.info('Database pool closed');

  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
