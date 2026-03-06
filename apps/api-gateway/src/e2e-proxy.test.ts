/**
 * E2E proxy chain tests — validates the full gateway → orchestrator proxy path
 * including auth, routing, error handling, and kill switch flow.
 *
 * These tests mount the real gateway server (with mocked infra) and verify
 * the orchestrator proxy routes work end-to-end through the middleware stack
 * (CORS → logging → auth → rate-limit → proxy).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const originalFetch = globalThis.fetch

process.env.PIPELINE_API_KEY = 'e2e-test-key'
// ORCHESTRATOR_INTERNAL_URL not set — uses default http://orchestrator:8080
// This matches production behavior where the env var resolves at module load time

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

const AUTH = { Authorization: 'Bearer e2e-test-key' }
const UPSTREAM = 'http://orchestrator:8080'

function mockOrchestratorResponse(body: unknown, status = 200) {
  globalThis.fetch = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  )
}

describe('E2E Proxy Chain Tests', () => {
  beforeEach(() => {
    globalThis.fetch = originalFetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  describe('Full proxy chain: dashboard → gateway → orchestrator', () => {
    it('GET /v1/orchestrator/status returns orchestrator status through full middleware stack', async () => {
      mockOrchestratorResponse({
        mode: 'shadow',
        running: true,
        paused: { all: false, reviews: false, tickets: false },
        uptime: 3600,
        timestamp: '2026-03-05T00:00:00.000Z',
      })

      const res = await app.request('/v1/orchestrator/status', { headers: AUTH })
      expect(res.status).toBe(200)

      const body = (await res.json()) as {
        mode: string
        running: boolean
        paused: { all: boolean; reviews: boolean; tickets: boolean }
      }
      expect(body.mode).toBe('shadow')
      expect(body.running).toBe(true)
      expect(body.paused.all).toBe(false)
      expect(body.paused.reviews).toBe(false)
      expect(body.paused.tickets).toBe(false)

      // Verify the upstream URL was correct
      const fetchCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(fetchCall[0]).toBe(`${UPSTREAM}/api/status`)
    })

    it('GET /v1/orchestrator/costs?days=7 proxies query params correctly', async () => {
      mockOrchestratorResponse({
        summary: {
          gcp: { daily: 1.2, weekly: 8.4, monthly: 36 },
          amp: { daily: 5.0, weekly: 35, monthly: 150, balance: 450 },
          dispatch: { daily: 0.5, weekly: 3.5, monthly: 15 },
          total: { daily: 6.7, weekly: 46.9, monthly: 201 },
        },
        trends: [{ date: '2026-03-04', gcp: 1.1, amp: 4.8, dispatch: 0.5, total: 6.4 }],
      })

      const res = await app.request('/v1/orchestrator/costs?days=7', { headers: AUTH })
      expect(res.status).toBe(200)

      const body = (await res.json()) as { summary: { total: { daily: number } } }
      expect(body.summary.total.daily).toBe(6.7)
    })

    it('GET /v1/orchestrator/alerts returns active alerts', async () => {
      mockOrchestratorResponse({
        alerts: [
          {
            id: 'alert-1',
            type: 'spike',
            severity: 'warning',
            message: 'GCP cost spike detected',
            source: 'gcp',
            currentValue: 5.0,
            threshold: 2.4,
            createdAt: '2026-03-05T00:00:00.000Z',
            acknowledged: false,
          },
        ],
      })

      const res = await app.request('/v1/orchestrator/alerts', { headers: AUTH })
      expect(res.status).toBe(200)

      const body = (await res.json()) as { alerts: Array<{ id: string; type: string }> }
      expect(body.alerts).toHaveLength(1)
      expect(body.alerts[0].type).toBe('spike')
    })
  })

  describe('Kill switch E2E: pause/resume through proxy chain', () => {
    it('POST /v1/orchestrator/pause pauses all workflows', async () => {
      mockOrchestratorResponse({
        success: true,
        paused: { all: true, reviews: true, tickets: true },
      })

      const res = await app.request('/v1/orchestrator/pause', {
        method: 'POST',
        headers: { ...AUTH, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow: 'all',
          actor: 'dashboard',
          reason: 'Emergency kill switch',
        }),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as { success: boolean; paused: { all: boolean } }
      expect(body.success).toBe(true)
      expect(body.paused.all).toBe(true)

      // Verify POST body was forwarded
      const fetchCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(fetchCall[0]).toBe(`${UPSTREAM}/api/pause`)
      expect(fetchCall[1].method).toBe('POST')
    })

    it('POST /v1/orchestrator/pause can pause only reviews', async () => {
      mockOrchestratorResponse({
        success: true,
        paused: { all: false, reviews: true, tickets: false },
      })

      const res = await app.request('/v1/orchestrator/pause', {
        method: 'POST',
        headers: { ...AUTH, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflow: 'reviews',
          actor: 'dashboard',
          reason: 'Pausing reviews only',
        }),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as { paused: { reviews: boolean; tickets: boolean } }
      expect(body.paused.reviews).toBe(true)
      expect(body.paused.tickets).toBe(false)
    })

    it('POST /v1/orchestrator/resume resumes all workflows', async () => {
      mockOrchestratorResponse({
        success: true,
        paused: { all: false, reviews: false, tickets: false },
      })

      const res = await app.request('/v1/orchestrator/resume', {
        method: 'POST',
        headers: { ...AUTH, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all', actor: 'dashboard' }),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as { success: boolean; paused: { all: boolean } }
      expect(body.success).toBe(true)
      expect(body.paused.all).toBe(false)
    })

    it('POST /v1/orchestrator/alerts/:id/acknowledge acknowledges alert through proxy', async () => {
      mockOrchestratorResponse({ success: true })

      const res = await app.request('/v1/orchestrator/alerts/alert-1/acknowledge', {
        method: 'POST',
        headers: AUTH,
      })

      expect(res.status).toBe(200)
      const fetchCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(fetchCall[0]).toBe(`${UPSTREAM}/api/alerts/alert-1/acknowledge`)
    })

    it('kill switch sequence: pause → verify paused → resume → verify resumed', async () => {
      // Step 1: Pause
      mockOrchestratorResponse({
        success: true,
        paused: { all: true, reviews: true, tickets: true },
      })
      const pauseRes = await app.request('/v1/orchestrator/pause', {
        method: 'POST',
        headers: { ...AUTH, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all', actor: 'dashboard', reason: 'Kill switch test' }),
      })
      expect(pauseRes.status).toBe(200)

      // Step 2: Check status shows paused
      mockOrchestratorResponse({
        mode: 'live',
        running: true,
        paused: { all: true, reviews: true, tickets: true },
      })
      const statusRes = await app.request('/v1/orchestrator/status', { headers: AUTH })
      const status = (await statusRes.json()) as { paused: { all: boolean } }
      expect(status.paused.all).toBe(true)

      // Step 3: Resume
      mockOrchestratorResponse({
        success: true,
        paused: { all: false, reviews: false, tickets: false },
      })
      const resumeRes = await app.request('/v1/orchestrator/resume', {
        method: 'POST',
        headers: { ...AUTH, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all', actor: 'dashboard' }),
      })
      expect(resumeRes.status).toBe(200)

      // Step 4: Verify resumed
      mockOrchestratorResponse({
        mode: 'live',
        running: true,
        paused: { all: false, reviews: false, tickets: false },
      })
      const finalRes = await app.request('/v1/orchestrator/status', { headers: AUTH })
      const finalStatus = (await finalRes.json()) as { paused: { all: boolean } }
      expect(finalStatus.paused.all).toBe(false)
    })
  })

  describe('Auth enforcement on proxy routes', () => {
    it('rejects unauthenticated requests to all orchestrator endpoints', async () => {
      const endpoints = [
        { path: '/v1/orchestrator/status', method: 'GET' },
        { path: '/v1/orchestrator/pause', method: 'POST' },
        { path: '/v1/orchestrator/resume', method: 'POST' },
        { path: '/v1/orchestrator/costs', method: 'GET' },
        { path: '/v1/orchestrator/alerts', method: 'GET' },
        { path: '/v1/orchestrator/alerts/abc/acknowledge', method: 'POST' },
      ]

      for (const { path, method } of endpoints) {
        const res = await app.request(path, { method })
        expect(res.status, `Expected 401 for ${method} ${path}`).toBe(401)
      }
    })

    it('rejects wrong API key on proxy routes', async () => {
      const res = await app.request('/v1/orchestrator/status', {
        headers: { Authorization: 'Bearer wrong-key' },
      })
      expect(res.status).toBe(401)
    })
  })

  describe('Error propagation through proxy chain', () => {
    it('propagates 503 when orchestrator control is not configured', async () => {
      mockOrchestratorResponse({ error: 'Control not configured' }, 503)

      const res = await app.request('/v1/orchestrator/status', { headers: AUTH })
      expect(res.status).toBe(503)
    })

    it('returns 502 with structured error when orchestrator is down', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

      const res = await app.request('/v1/orchestrator/status', { headers: AUTH })
      expect(res.status).toBe(502)
      const body = (await res.json()) as { error: string }
      expect(body.error).toBe('Orchestrator unavailable')
    })

    it('propagates 404 for unknown alert ID', async () => {
      mockOrchestratorResponse({ error: 'Alert not found' }, 404)

      const res = await app.request('/v1/orchestrator/alerts/nonexistent/acknowledge', {
        method: 'POST',
        headers: AUTH,
      })
      expect(res.status).toBe(404)
    })
  })

  describe('Public status endpoint (unauthenticated)', () => {
    it('returns orchestrator health without auth at /public/orchestrator/status', async () => {
      mockOrchestratorResponse({ status: 'ok', mode: 'shadow', uptime: 3600 })

      // The public endpoint hits /health, not /api/status
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'ok', mode: 'shadow', uptime: 3600 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )

      const res = await app.request('/public/orchestrator/status')
      expect(res.status).toBe(200)
      const body = (await res.json()) as { status: string; mode: string }
      expect(body.status).toBe('ok')
      expect(body.mode).toBe('shadow')

      // Verify it hit /health not /api/status
      const fetchCall = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(fetchCall[0]).toBe(`${UPSTREAM}/health`)
    })

    it('returns 502 with unavailable status when orchestrator is down', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

      const res = await app.request('/public/orchestrator/status')
      expect(res.status).toBe(502)
      const body = (await res.json()) as { status: string }
      expect(body.status).toBe('unavailable')
    })
  })
})
