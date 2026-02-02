import type { Redis } from 'ioredis';

const RATE_LIMIT_KEY = 'notion:rate_limit';
const REQUESTS_PER_SECOND = 3;
const WINDOW_MS = 1000;

export interface RateLimitResult {
  allowed: boolean;
  waitMs: number;
}

export async function acquireToken(redis: Redis): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = now - WINDOW_MS;

  const pipeline = redis.pipeline();

  pipeline.zremrangebyscore(RATE_LIMIT_KEY, 0, windowStart);
  pipeline.zcard(RATE_LIMIT_KEY);
  pipeline.zadd(RATE_LIMIT_KEY, now.toString(), `${now}:${Math.random()}`);
  pipeline.pexpire(RATE_LIMIT_KEY, WINDOW_MS * 2);

  const results = await pipeline.exec();

  if (!results) {
    return { allowed: false, waitMs: WINDOW_MS };
  }

  const currentCount = results[1]?.[1] as number;

  if (currentCount >= REQUESTS_PER_SECOND) {
    await redis.zrem(RATE_LIMIT_KEY, `${now}:${Math.random()}`);

    const oldestResult = await redis.zrange(RATE_LIMIT_KEY, 0, 0, 'WITHSCORES');
    if (oldestResult.length >= 2) {
      const oldestTimestamp = parseInt(oldestResult[1], 10);
      const waitMs = Math.max(0, oldestTimestamp + WINDOW_MS - now);
      return { allowed: false, waitMs };
    }

    return { allowed: false, waitMs: WINDOW_MS };
  }

  return { allowed: true, waitMs: 0 };
}

export async function waitForToken(redis: Redis): Promise<void> {
  let result = await acquireToken(redis);

  while (!result.allowed) {
    await sleep(result.waitMs);
    result = await acquireToken(redis);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
