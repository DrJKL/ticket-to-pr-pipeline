import { describe, it, expect, beforeEach, vi } from 'vitest'
import { OrchestratorControl } from './control.js'
import type { RedisLike, PauseState } from './control.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createRedisMock(): RedisLike & {
  get: ReturnType<typeof vi.fn>
  set: ReturnType<typeof vi.fn>
  hgetall: ReturnType<typeof vi.fn>
  hset: ReturnType<typeof vi.fn>
} {
  const store: Record<string, Record<string, string>> = {}
  return {
    get: vi.fn(async (_key: string) => null),
    set: vi.fn(async (_key: string, _value: string) => 'OK'),
    hgetall: vi.fn(async (key: string) => store[key] ?? {}),
    hset: vi.fn(async (key: string, field: string, value: string) => {
      store[key] ??= {}
      store[key][field] = value
      return 1
    }),
  }
}

describe('OrchestratorControl', () => {
  describe('without Redis (local state only)', () => {
    let control: OrchestratorControl

    beforeEach(() => {
      control = new OrchestratorControl()
    })

    it('initial state — all workflows unpaused', async () => {
      const state = await control.getState()
      expect(state).toEqual({ all: false, reviews: false, tickets: false })
    })

    it('pause "all" pauses everything', async () => {
      const state = await control.pause('all', 'admin', 'maintenance')
      expect(state).toEqual({ all: true, reviews: true, tickets: true })
    })

    it('resume "all" resumes everything', async () => {
      await control.pause('all', 'admin')
      const state = await control.resume('all', 'admin')
      expect(state).toEqual({ all: false, reviews: false, tickets: false })
    })

    it('pause individual workflow — only that workflow paused', async () => {
      const state = await control.pause('reviews', 'admin')
      expect(state.reviews).toBe(true)
      expect(state.tickets).toBe(false)
      expect(state.all).toBe(false)
    })

    it('resume individual workflow', async () => {
      await control.pause('reviews', 'admin')
      const state = await control.resume('reviews', 'admin')
      expect(state.reviews).toBe(false)
    })

    it('isPaused("reviews") returns true when "all" is paused (cascading)', async () => {
      await control.pause('all', 'admin')
      expect(await control.isPaused('reviews')).toBe(true)
    })

    it('isPaused("tickets") returns true when "all" is paused (cascading)', async () => {
      await control.pause('all', 'admin')
      expect(await control.isPaused('tickets')).toBe(true)
    })

    it('isPaused("all") returns false when only "reviews" is paused', async () => {
      await control.pause('reviews', 'admin')
      expect(await control.isPaused('all')).toBe(false)
    })

    it('pause then resume same workflow returns to unpaused', async () => {
      await control.pause('tickets', 'admin')
      expect(await control.isPaused('tickets')).toBe(true)
      await control.resume('tickets', 'admin')
      expect(await control.isPaused('tickets')).toBe(false)
    })

    it('getState returns correct state after multiple pause/resume operations', async () => {
      await control.pause('reviews', 'admin')
      await control.pause('tickets', 'admin')
      await control.resume('reviews', 'admin')

      const state = await control.getState()
      expect(state).toEqual({ all: false, reviews: false, tickets: true })
    })

    it('multiple rapid pause/resume operations maintain consistency', async () => {
      await control.pause('all', 'admin')
      await control.resume('all', 'admin')
      await control.pause('reviews', 'admin')
      await control.resume('reviews', 'admin')
      await control.pause('tickets', 'admin')

      const state = await control.getState()
      expect(state.all).toBe(false)
      expect(state.reviews).toBe(false)
      expect(state.tickets).toBe(true)

      expect(await control.isPaused('tickets')).toBe(true)
      expect(await control.isPaused('reviews')).toBe(false)
    })
  })

  describe('audit log', () => {
    it('records all pause/resume actions with actor, reason, timestamp', async () => {
      const control = new OrchestratorControl()
      const before = new Date()

      await control.pause('reviews', 'alice', 'deploying hotfix')
      await control.resume('reviews', 'bob')

      const log = control.getAuditLog()
      expect(log).toHaveLength(2)

      expect(log[0].action).toBe('pause')
      expect(log[0].workflow).toBe('reviews')
      expect(log[0].actor).toBe('alice')
      expect(log[0].reason).toBe('deploying hotfix')
      expect(log[0].timestamp.getTime()).toBeGreaterThanOrEqual(before.getTime())

      expect(log[1].action).toBe('resume')
      expect(log[1].workflow).toBe('reviews')
      expect(log[1].actor).toBe('bob')
      expect(log[1].reason).toBeUndefined()
    })

    it('returns a copy — mutations do not affect internal state', async () => {
      const control = new OrchestratorControl()
      await control.pause('all', 'admin')

      const log1 = control.getAuditLog()
      log1.pop()

      const log2 = control.getAuditLog()
      expect(log2).toHaveLength(1)
    })
  })

  describe('with Redis mock', () => {
    let redis: ReturnType<typeof createRedisMock>
    let control: OrchestratorControl

    beforeEach(() => {
      redis = createRedisMock()
      control = new OrchestratorControl(redis)
    })

    it('pause calls hset on Redis', async () => {
      await control.pause('reviews', 'admin')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'reviews', 'true')
    })

    it('resume calls hset on Redis with "false"', async () => {
      await control.pause('reviews', 'admin')
      await control.resume('reviews', 'admin')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'reviews', 'false')
    })

    it('pause "all" sets all three keys in Redis', async () => {
      await control.pause('all', 'admin')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'all', 'true')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'reviews', 'true')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'tickets', 'true')
    })

    it('resume "all" sets all three keys to false in Redis', async () => {
      await control.pause('all', 'admin')
      await control.resume('all', 'admin')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'all', 'false')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'reviews', 'false')
      expect(redis.hset).toHaveBeenCalledWith('orchestrator:pause_state', 'tickets', 'false')
    })

    it('getState calls hgetall and returns parsed state', async () => {
      await control.pause('reviews', 'admin')
      const state = await control.getState()
      expect(redis.hgetall).toHaveBeenCalledWith('orchestrator:pause_state')
      expect(state.reviews).toBe(true)
      expect(state.tickets).toBe(false)
    })

    it('isPaused uses Redis state with cascading "all"', async () => {
      await control.pause('all', 'admin')
      expect(await control.isPaused('reviews')).toBe(true)
      expect(await control.isPaused('tickets')).toBe(true)
    })

    it('getState returns correct state after multiple operations via Redis', async () => {
      await control.pause('all', 'admin')
      await control.resume('reviews', 'admin')

      const state = await control.getState()
      expect(state.all).toBe(true)
      expect(state.reviews).toBe(false)
      expect(state.tickets).toBe(true)
    })
  })
})
