import { describe, it, expect, vi } from 'vitest'
import { createApp } from './server.js'
import type { OrchestratorConfig } from './config.js'

function testConfig(overrides: Partial<OrchestratorConfig> = {}): OrchestratorConfig {
  return {
    mode: 'shadow',
    githubPollIntervalMs: 300_000,
    notionPollIntervalMs: 300_000,
    settleTimerMs: 1_800_000,
    settleTimerMaxMs: 14_400_000,
    maintenanceIntervalMs: 1_200_000,
    maxMaintenanceCycles: 3,
    maxRetries: 3,
    slackChannelId: '',
    githubUser: '',
    notionDatabaseId: '',
    ...overrides,
  }
}

describe('server endpoints', () => {
  describe('GET /health', () => {
    it('returns 200 with status, mode, uptime, and timestamp', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/health')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toHaveProperty('status', 'ok')
      expect(body).toHaveProperty('mode')
      expect(body).toHaveProperty('uptime')
      expect(body).toHaveProperty('timestamp')
    })

    it('includes mode: shadow in shadow mode', async () => {
      const app = createApp(testConfig({ mode: 'shadow' }))
      const res = await app.request('/health')
      const body = (await res.json()) as Record<string, unknown>
      expect(body.mode).toBe('shadow')
    })

    it('includes mode: live in live mode', async () => {
      const app = createApp(testConfig({ mode: 'live' }))
      const res = await app.request('/health')
      const body = (await res.json()) as Record<string, unknown>
      expect(body.mode).toBe('live')
    })

    it('returns a valid ISO timestamp', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/health')
      const body = (await res.json()) as Record<string, unknown>
      const parsed = new Date(body.timestamp as string)
      expect(parsed.toISOString()).toBe(body.timestamp)
    })

    it('returns uptime as a positive number', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/health')
      const body = (await res.json()) as Record<string, unknown>
      expect(typeof body.uptime).toBe('number')
      expect(body.uptime).toBeGreaterThan(0)
    })

    it('matches expected response shape', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/health')
      const body = await res.json()
      expect(body).toEqual({
        status: 'ok',
        mode: expect.stringMatching(/^(shadow|live)$/),
        uptime: expect.any(Number),
        timestamp: expect.any(String),
      })
    })

    it('returns JSON content-type', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/health')
      expect(res.headers.get('content-type')).toMatch(/application\/json/)
    })
  })

  describe('GET /ready', () => {
    it('returns 200 with status ready and mode', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/ready')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({ status: 'ready', mode: 'shadow' })
    })

    it('returns JSON content-type', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/ready')
      expect(res.headers.get('content-type')).toMatch(/application\/json/)
    })
  })

  describe('GET /', () => {
    it('returns service info with version', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        service: 'orchestrator',
        mode: 'shadow',
        version: '0.1.0',
      })
    })

    it('returns JSON content-type', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/')
      expect(res.headers.get('content-type')).toMatch(/application\/json/)
    })
  })

  describe('GET /unknown', () => {
    it('returns 404 for unknown routes', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/unknown')
      expect(res.status).toBe(404)
    })
  })
})

// --- Mock factories for API endpoint tests ---

function createMockControl() {
  return {
    getState: vi.fn().mockResolvedValue({ all: false, reviews: false, tickets: false }),
    pause: vi.fn().mockResolvedValue({ all: true, reviews: true, tickets: true }),
    resume: vi.fn().mockResolvedValue({ all: false, reviews: false, tickets: false }),
    isPaused: vi.fn().mockResolvedValue(false),
    getAuditLog: vi.fn().mockReturnValue([]),
  }
}

function createMockCostService() {
  return {
    getSummary: vi.fn().mockResolvedValue({
      gcp: { daily: 5.5, weekly: 35.0, monthly: 150.0 },
      amp: { daily: 2.3, weekly: 15.0, monthly: 60.0, balance: 241.65 },
      dispatch: { daily: 0.8, weekly: 5.0, monthly: 20.0 },
      total: { daily: 8.6, weekly: 55.0, monthly: 230.0 },
    }),
    getTrends: vi
      .fn()
      .mockResolvedValue([{ date: '2026-03-04', gcp: 5.5, amp: 2.3, dispatch: 0.8, total: 8.6 }]),
  }
}

function createMockAlerting() {
  return {
    getActiveAlerts: vi.fn().mockReturnValue([]),
    acknowledgeAlert: vi.fn().mockReturnValue(true),
    evaluate: vi.fn().mockReturnValue([]),
    clearAcknowledged: vi.fn().mockReturnValue(0),
  }
}

describe('API endpoints', () => {
  describe('GET /api/status', () => {
    it('returns mode, running, and pause state', async () => {
      const control = createMockControl()
      const app = createApp(testConfig(), { control })
      const res = await app.request('/api/status')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toMatchObject({
        mode: 'shadow',
        running: true,
        paused: { all: false, reviews: false, tickets: false },
      })
      expect(body).toHaveProperty('uptime')
      expect(body).toHaveProperty('timestamp')
    })

    it('returns 503 when control not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/status')
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Control not configured' })
    })
  })

  describe('POST /api/pause', () => {
    it('pauses a specific workflow and returns result', async () => {
      const control = createMockControl()
      const app = createApp(testConfig(), { control })
      const res = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'reviews', actor: 'test', reason: 'testing' }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        paused: { all: true, reviews: true, tickets: true },
      })
      expect(control.pause).toHaveBeenCalledWith('reviews', 'test', 'testing')
    })

    it('defaults to workflow=all and actor=dashboard', async () => {
      const control = createMockControl()
      const app = createApp(testConfig(), { control })
      const res = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(200)
      expect(control.pause).toHaveBeenCalledWith('all', 'dashboard', undefined)
    })

    it('returns 503 when control not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Control not configured' })
    })
  })

  describe('POST /api/resume', () => {
    it('resumes a workflow and returns result', async () => {
      const control = createMockControl()
      const app = createApp(testConfig(), { control })
      const res = await app.request('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'tickets', actor: 'admin', reason: 'done' }),
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({
        success: true,
        paused: { all: false, reviews: false, tickets: false },
      })
      expect(control.resume).toHaveBeenCalledWith('tickets', 'admin', 'done')
    })

    it('returns 503 when control not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Control not configured' })
    })
  })

  describe('GET /api/costs', () => {
    it('returns summary and trends', async () => {
      const costService = createMockCostService()
      const app = createApp(testConfig(), { costService })
      const res = await app.request('/api/costs')
      expect(res.status).toBe(200)
      const body = (await res.json()) as Record<string, unknown>
      expect(body).toHaveProperty('summary')
      expect(body).toHaveProperty('trends')
      expect((body.summary as Record<string, Record<string, number>>).total.daily).toBe(8.6)
      expect(body.trends as unknown[]).toHaveLength(1)
      expect(costService.getTrends).toHaveBeenCalledWith(30)
    })

    it('passes days query parameter', async () => {
      const costService = createMockCostService()
      const app = createApp(testConfig(), { costService })
      const res = await app.request('/api/costs?days=7')
      expect(res.status).toBe(200)
      expect(costService.getTrends).toHaveBeenCalledWith(7)
    })

    it('returns 503 when cost service not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/costs')
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Cost service not configured' })
    })
  })

  describe('GET /api/alerts', () => {
    it('returns active alerts', async () => {
      const alerting = createMockAlerting()
      const app = createApp(testConfig(), { alerting })
      const res = await app.request('/api/alerts')
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({ alerts: [] })
    })

    it('returns 503 when alerting not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/alerts')
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Alerting not configured' })
    })
  })

  describe('POST /api/alerts/:id/acknowledge', () => {
    it('acknowledges an alert', async () => {
      const alerting = createMockAlerting()
      const app = createApp(testConfig(), { alerting })
      const res = await app.request('/api/alerts/alert-123/acknowledge', {
        method: 'POST',
      })
      expect(res.status).toBe(200)
      const body = await res.json()
      expect(body).toEqual({ success: true })
      expect(alerting.acknowledgeAlert).toHaveBeenCalledWith('alert-123')
    })

    it('returns 404 when alert not found', async () => {
      const alerting = createMockAlerting()
      alerting.acknowledgeAlert.mockReturnValue(false)
      const app = createApp(testConfig(), { alerting })
      const res = await app.request('/api/alerts/nonexistent/acknowledge', {
        method: 'POST',
      })
      expect(res.status).toBe(404)
      const body = await res.json()
      expect(body).toEqual({ error: 'Alert not found' })
    })

    it('returns 503 when alerting not configured', async () => {
      const app = createApp(testConfig())
      const res = await app.request('/api/alerts/alert-123/acknowledge', {
        method: 'POST',
      })
      expect(res.status).toBe(503)
      const body = await res.json()
      expect(body).toEqual({ error: 'Alerting not configured' })
    })
  })
})
