import { Context, Next } from 'hono';
import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'api-gateway' });

export async function loggingMiddleware(c: Context, next: Next) {
  const start = Date.now();
  const requestId = crypto.randomUUID();

  c.header('X-Request-ID', requestId);

  const method = c.req.method;
  const path = c.req.path;
  const agentId = c.req.header('X-Agent-ID') || '-';

  await next();

  const duration = Date.now() - start;
  const status = c.res.status;

  logger.info({ requestId, method, path, status, duration, agentId }, 'Request completed');
}
