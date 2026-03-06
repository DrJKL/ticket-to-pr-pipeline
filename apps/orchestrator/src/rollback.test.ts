/**
 * Rollback procedure tests — validates all three rollback mechanisms work:
 * 1. Redis-backed pause (OrchestratorControl kill switch)
 * 2. Environment variable flip (ORCHESTRATOR_MODE=shadow)
 * 3. Config-driven mode switch (shadow vs live behavior)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createApp } from './server.js'
import type { ServerControl } from './server.js'
import type { OrchestratorConfig } from './config.js'

function makeConfig(overrides: Partial<OrchestratorConfig> = {}): OrchestratorConfig {
  return {
    mode: 'live',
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

describe('Rollback procedures', () => {
  let control: ServerControl

  beforeEach(() => {
    control = {
      getState: vi.fn().mockResolvedValue({ all: false, reviews: false, tickets: false }),
      pause: vi.fn().mockResolvedValue({ all: true, reviews: true, tickets: true }),
      resume: vi.fn().mockResolvedValue({ all: false, reviews: false, tickets: false }),
    }
  })

  describe('1. Redis kill switch (OrchestratorControl)', () => {
    it('pause all → status shows paused → resume all → status shows running', async () => {
      const app = createApp(makeConfig(), { control })

      // Pause
      const pauseRes = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all', actor: 'runbook', reason: 'Rollback test' }),
      })
      expect(pauseRes.status).toBe(200)
      const pauseBody = (await pauseRes.json()) as { success: boolean }
      expect(pauseBody.success).toBe(true)
      expect(control.pause).toHaveBeenCalledWith('all', 'runbook', 'Rollback test')

      // Status shows paused
      ;(control.getState as ReturnType<typeof vi.fn>).mockResolvedValue({
        all: true,
        reviews: true,
        tickets: true,
      })
      const statusRes = await app.request('/api/status')
      const status = (await statusRes.json()) as { paused: { all: boolean } }
      expect(status.paused.all).toBe(true)

      // Resume
      const resumeRes = await app.request('/api/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all', actor: 'runbook' }),
      })
      expect(resumeRes.status).toBe(200)
      expect(control.resume).toHaveBeenCalledWith('all', 'runbook', undefined)
    })

    it('pause only reviews while tickets continue', async () => {
      ;(control.pause as ReturnType<typeof vi.fn>).mockResolvedValue({
        all: false,
        reviews: true,
        tickets: false,
      })

      const app = createApp(makeConfig(), { control })

      const res = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'reviews', actor: 'runbook' }),
      })

      const body = (await res.json()) as { paused: { reviews: boolean; tickets: boolean } }
      expect(body.paused.reviews).toBe(true)
      expect(body.paused.tickets).toBe(false)
    })
  })

  describe('2. Environment variable rollback (mode switch)', () => {
    it('shadow mode config is reported correctly via /api/status', async () => {
      const shadowConfig = makeConfig({ mode: 'shadow' })
      const app = createApp(shadowConfig, { control })

      const res = await app.request('/api/status')
      const body = (await res.json()) as { mode: string }
      expect(body.mode).toBe('shadow')
    })

    it('live mode config is reported correctly via /api/status', async () => {
      const liveConfig = makeConfig({ mode: 'live' })
      const app = createApp(liveConfig, { control })

      const res = await app.request('/api/status')
      const body = (await res.json()) as { mode: string }
      expect(body.mode).toBe('live')
    })

    it('health endpoint shows current mode for monitoring', async () => {
      const app = createApp(makeConfig({ mode: 'live' }))

      const res = await app.request('/health')
      const body = (await res.json()) as { mode: string; status: string }
      expect(body.mode).toBe('live')
      expect(body.status).toBe('ok')
    })
  })

  describe('3. Graceful degradation without control service', () => {
    it('returns 503 when control is not configured', async () => {
      const app = createApp(makeConfig(), {})

      const res = await app.request('/api/status')
      expect(res.status).toBe(503)
    })

    it('returns 503 for pause when control is not configured', async () => {
      const app = createApp(makeConfig(), {})

      const res = await app.request('/api/pause', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workflow: 'all' }),
      })
      expect(res.status).toBe(503)
    })

    it('health endpoint works even without control service', async () => {
      const app = createApp(makeConfig(), {})

      const res = await app.request('/health')
      expect(res.status).toBe(200)
    })
  })
})
