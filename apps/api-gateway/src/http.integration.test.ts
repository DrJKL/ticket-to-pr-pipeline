import { describe, it, expect, vi, afterEach } from 'vitest'

const originalFetch = globalThis.fetch

process.env.PIPELINE_API_KEY = 'test-api-key'

vi.mock('./middleware/logging.js', () => ({
  loggingMiddleware: vi.fn().mockImplementation(async (_c, next) => {
    await next()
  }),
}))

vi.mock('@pipeline/db', () => ({
  getPool: () => ({
    query: vi.fn().mockResolvedValue({ rows: [{ count: 1 }] }),
  }),
}))

vi.mock('ioredis', () => ({
  default: vi.fn().mockImplementation(() => ({
    ping: vi.fn().mockResolvedValue('PONG'),
    connect: vi.fn().mockResolvedValue(undefined),
    quit: vi.fn().mockResolvedValue(undefined),
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    ttl: vi.fn().mockResolvedValue(60),
    on: vi.fn(),
  })),
}))

vi.mock('@google-cloud/pubsub', () => ({
  PubSub: vi.fn().mockImplementation(() => ({
    getTopics: vi.fn().mockResolvedValue([[]]),
    close: vi.fn().mockResolvedValue(undefined),
  })),
}))

import { app } from './server.js'

describe('HTTP Integration Tests', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  describe('Health endpoints', () => {
    it('GET /health/live returns 200', async () => {
      const res = await app.request('/health/live')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { status: string }
      expect(body.status).toBe('alive')
    })

    it('GET /health returns 200', async () => {
      const res = await app.request('/health')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { status: string }
      expect(body.status).toBe('ok')
    })

    it('GET /health/ready returns 200 when db connected', async () => {
      const res = await app.request('/health/ready')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { status: string; checks: { database: string } }
      expect(body.status).toBe('ready')
      expect(body.checks.database).toBe('ok')
    })
  })

  describe('Auth middleware', () => {
    it('returns 401 for /v1/* without Authorization header', async () => {
      const res = await app.request('/v1/tickets')
      expect(res.status).toBe(401)
    })

    it('returns 401 for /v1/* with invalid token format', async () => {
      const res = await app.request('/v1/tickets', {
        headers: { Authorization: 'InvalidFormat' },
      })
      expect(res.status).toBe(401)
    })

    it('returns 401 for /v1/* with wrong token', async () => {
      const res = await app.request('/v1/tickets', {
        headers: { Authorization: 'Bearer wrong-token' },
      })
      expect(res.status).toBe(401)
    })
  })

  describe('404 handler', () => {
    it('returns 404 for unknown routes', async () => {
      const res = await app.request('/unknown-route')
      expect(res.status).toBe(404)
      const body = (await res.json()) as { error: string }
      expect(body.error).toBe('Not Found')
    })

    it('returns 404 for nested unknown routes', async () => {
      const res = await app.request('/some/deeply/nested/unknown')
      expect(res.status).toBe(404)
    })
  })

  describe('Auth protected health endpoint', () => {
    it('allows access to /v1/health with valid auth', async () => {
      const res = await app.request('/v1/health', {
        headers: { Authorization: 'Bearer test-api-key' },
      })
      expect(res.status).toBe(200)
    })
  })

  describe('Orchestrator proxy', () => {
    it('returns 401 for /v1/orchestrator/status without auth', async () => {
      const res = await app.request('/v1/orchestrator/status')
      expect(res.status).toBe(401)
    })

    it('proxies /v1/orchestrator/status with valid auth', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ mode: 'shadow', running: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )

      const res = await app.request('/v1/orchestrator/status', {
        headers: { Authorization: 'Bearer test-api-key' },
      })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { mode: string }
      expect(body.mode).toBe('shadow')
    })

    it('returns 502 when orchestrator is unreachable via /v1/orchestrator/*', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

      const res = await app.request('/v1/orchestrator/status', {
        headers: { Authorization: 'Bearer test-api-key' },
      })
      expect(res.status).toBe(502)
    })
  })

  describe('Public orchestrator status', () => {
    it('returns orchestrator health at /public/orchestrator/status', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'ok', mode: 'shadow' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )

      const res = await app.request('/public/orchestrator/status')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { status: string; mode: string }
      expect(body.status).toBe('ok')
    })

    it('returns 502 when orchestrator is unreachable at /public/orchestrator/status', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

      const res = await app.request('/public/orchestrator/status')
      expect(res.status).toBe(502)
      const body = (await res.json()) as { status: string }
      expect(body.status).toBe('unavailable')
    })
  })
})
