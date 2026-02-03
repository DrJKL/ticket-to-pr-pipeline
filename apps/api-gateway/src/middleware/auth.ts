import { Context, Next } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'api-gateway' });

export interface AuthContext {
  agentId: string | null;
}

declare module 'hono' {
  interface ContextVariableMap {
    auth: AuthContext;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  const apiKey = process.env.PIPELINE_API_KEY;

  if (!apiKey) {
    logger.error('PIPELINE_API_KEY not configured');
    throw new HTTPException(500, { message: 'Server configuration error' });
  }

  const authHeader = c.req.header('Authorization');

  if (!authHeader) {
    throw new HTTPException(401, { message: 'Authorization header required' });
  }

  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new HTTPException(401, { message: 'Invalid authorization format. Use: Bearer <token>' });
  }

  if (token !== apiKey) {
    throw new HTTPException(401, { message: 'Invalid API key' });
  }

  const agentId = c.req.header('X-Agent-ID') || null;

  c.set('auth', { agentId });

  await next();
}
