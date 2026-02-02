import { Context, Next } from 'hono';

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

  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      requestId,
      method,
      path,
      status,
      duration,
      agentId,
    })
  );
}
