import { Context, Next } from 'hono';
import { HTTPException } from 'hono/http-exception';
import Redis from 'ioredis';
import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'api-gateway' });

interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix?: string;
}

let redis: Redis | null = null;

function getRedis(): Redis | null {
  if (redis) return redis;

  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    logger.warn('REDIS_URL not configured, rate limiting disabled');
    return null;
  }

  redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => Math.min(times * 100, 3000),
  });

  redis.on('error', (err) => {
    logger.error({ err }, 'Redis error');
  });

  return redis;
}

export function rateLimitMiddleware(options: RateLimitOptions) {
  const { windowMs, max, keyPrefix = 'ratelimit' } = options;
  const windowSeconds = Math.ceil(windowMs / 1000);

  return async (c: Context, next: Next) => {
    const redisClient = getRedis();

    if (!redisClient) {
      await next();
      return;
    }

    const identifier =
      c.req.header('X-Agent-ID') ||
      c.req.header('X-Forwarded-For')?.split(',')[0] ||
      'anonymous';

    const key = `${keyPrefix}:${identifier}`;

    try {
      const current = await redisClient.incr(key);

      if (current === 1) {
        await redisClient.expire(key, windowSeconds);
      }

      const ttl = await redisClient.ttl(key);
      const remaining = Math.max(0, max - current);

      c.header('X-RateLimit-Limit', max.toString());
      c.header('X-RateLimit-Remaining', remaining.toString());
      c.header('X-RateLimit-Reset', (Date.now() + ttl * 1000).toString());

      if (current > max) {
        throw new HTTPException(429, {
          message: 'Too many requests, please try again later',
        });
      }
    } catch (err) {
      if (err instanceof HTTPException) throw err;
      logger.error({ err }, 'Rate limit error');
    }

    await next();
  };
}

export async function closeRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
  }
}
