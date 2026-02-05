import { Hono } from 'hono'
import { getPool } from '@pipeline/db'
import Redis from 'ioredis'
import { PubSub } from '@google-cloud/pubsub'
import { createLogger } from '@pipeline/logger'
import { getUptimeSeconds, getVersion } from '../services/metrics.js'

const logger = createLogger({ service: 'api-gateway' })

const health = new Hono()

interface HealthCheck {
  status: 'ok' | 'degraded' | 'failed'
  latencyMs?: number
  error?: string
}

interface FullHealthResponse {
  status: 'healthy' | 'degraded' | 'unhealthy'
  timestamp: string
  uptime_seconds: number
  version: string
  checks: {
    database: HealthCheck
    redis: HealthCheck
    pubsub: HealthCheck
  }
}

async function checkDatabase(): Promise<HealthCheck> {
  const start = Date.now()
  try {
    const pool = getPool()
    await pool.query('SELECT 1')
    return { status: 'ok', latencyMs: Date.now() - start }
  } catch (err) {
    return {
      status: 'failed',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown error',
    }
  }
}

async function checkRedis(): Promise<HealthCheck> {
  const redisUrl = process.env.REDIS_URL
  if (!redisUrl) {
    return { status: 'degraded', error: 'REDIS_URL not configured' }
  }

  const start = Date.now()
  let redis: Redis | null = null

  try {
    redis = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      connectTimeout: 5000,
      lazyConnect: true,
    })

    await redis.connect()
    await redis.ping()
    return { status: 'ok', latencyMs: Date.now() - start }
  } catch (err) {
    return {
      status: 'failed',
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Unknown error',
    }
  } finally {
    if (redis) {
      await redis.quit().catch(() => {})
    }
  }
}

async function checkPubSub(): Promise<HealthCheck> {
  const start = Date.now()
  try {
    const pubsub = new PubSub()
    const [topics] = await pubsub.getTopics({ pageSize: 1 })
    await pubsub.close()
    return {
      status: topics.length >= 0 ? 'ok' : 'ok',
      latencyMs: Date.now() - start,
    }
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Unknown error'
    if (
      errorMessage.includes('Could not load the default credentials') ||
      errorMessage.includes('GOOGLE_APPLICATION_CREDENTIALS')
    ) {
      return {
        status: 'degraded',
        latencyMs: Date.now() - start,
        error: 'GCP credentials not configured (expected in local dev)',
      }
    }
    return {
      status: 'failed',
      latencyMs: Date.now() - start,
      error: errorMessage,
    }
  }
}

health.get('/', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime_seconds: getUptimeSeconds(),
    version: getVersion(),
  })
})

health.get('/ready', async (c) => {
  try {
    const pool = getPool()
    await pool.query('SELECT 1')

    return c.json({
      status: 'ready',
      timestamp: new Date().toISOString(),
      checks: {
        database: 'ok',
      },
    })
  } catch (err) {
    logger.error({ err }, 'Readiness check failed')
    return c.json(
      {
        status: 'not_ready',
        timestamp: new Date().toISOString(),
        checks: {
          database: 'failed',
        },
      },
      503
    )
  }
})

health.get('/live', (c) => {
  return c.json({
    status: 'alive',
    timestamp: new Date().toISOString(),
    uptime_seconds: getUptimeSeconds(),
  })
})

health.get('/full', async (c) => {
  const [database, redis, pubsub] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    checkPubSub(),
  ])

  const checks = { database, redis, pubsub }

  let overallStatus: 'healthy' | 'degraded' | 'unhealthy' = 'healthy'

  if (database.status === 'failed') {
    overallStatus = 'unhealthy'
  } else if (
    redis.status === 'failed' ||
    pubsub.status === 'failed' ||
    database.status === 'degraded'
  ) {
    overallStatus = 'degraded'
  } else if (redis.status === 'degraded' || pubsub.status === 'degraded') {
    overallStatus = 'degraded'
  }

  const response: FullHealthResponse = {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    uptime_seconds: getUptimeSeconds(),
    version: getVersion(),
    checks,
  }

  const httpStatus = overallStatus === 'unhealthy' ? 503 : 200

  return c.json(response, httpStatus)
})

export { health }
