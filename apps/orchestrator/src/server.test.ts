import { describe, it, expect } from 'vitest'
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
