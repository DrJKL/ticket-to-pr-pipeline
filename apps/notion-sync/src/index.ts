import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { handleNotionSync, type SyncMessage } from './handler.js';

const app = new Hono();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 15,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err: Error) => {
  console.error('Unexpected database pool error:', err);
});

const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');

redis.on('error', (err: Error) => {
  console.error('Redis connection error:', err);
});

app.get('/health', async (c) => {
  const checks: { db: boolean; redis: boolean } = {
    db: false,
    redis: false,
  };

  try {
    await pool.query('SELECT 1');
    checks.db = true;
  } catch {
    console.error('Database health check failed');
  }

  try {
    await redis.ping();
    checks.redis = true;
  } catch {
    console.error('Redis health check failed');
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

    console.log(`Processing sync request: ${message.action} for ticket ${message.ticketId}`);

    const result = await handleNotionSync(pool, redis, message);

    if (result.success) {
      return c.json({ status: 'ok' }, 200);
    } else {
      console.error(`Sync failed: ${result.error}`);
      return c.json({ status: 'ok' }, 200);
    }
  } catch (error) {
    console.error('Error processing Pub/Sub message:', error);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

const port = parseInt(process.env.PORT ?? '8080', 10);

const server = serve({
  fetch: app.fetch,
  port,
});

console.log(`Notion-sync worker listening on port ${port}`);

async function shutdown() {
  console.log('Shutting down gracefully...');

  server.close(() => {
    console.log('HTTP server closed');
  });

  await redis.quit();
  console.log('Redis connection closed');

  await pool.end();
  console.log('Database pool closed');

  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
