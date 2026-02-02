import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { Pool } from 'pg';
import { handleDLQMessage, type DLQMessage } from './handler.js';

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
    console.error('Health check failed:', error);
    return c.json({ status: 'unhealthy', database: 'disconnected' }, 503);
  }
});

app.post('/', async (c) => {
  try {
    const body = await c.req.json<PubSubPushMessage>();
    const data = Buffer.from(body.message.data, 'base64').toString('utf-8');
    const message: DLQMessage = JSON.parse(data);

    console.log(`Received DLQ message: ${body.message.messageId}`);

    await handleDLQMessage(pool, message);

    return c.json({ status: 'ok' });
  } catch (error) {
    console.error('Error processing message:', error);
    return c.json({ error: 'Failed to process message' }, 500);
  }
});

const port = parseInt(process.env.PORT ?? '8080', 10);

const server = serve({
  fetch: app.fetch,
  port,
});

console.log(`Retry worker listening on port ${port}`);

async function shutdown() {
  console.log('Shutting down...');
  server.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { handleDLQMessage } from './handler.js';
export type { DLQMessage } from './handler.js';
