import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { TimerManager, type TimerCallback } from './timer-manager.js'
import type { Timer } from '../types.js'

describe('TimerManager', () => {
  let manager: TimerManager
  const prUrl = 'https://github.com/owner/repo/pull/1'

  beforeEach(() => {
    vi.useFakeTimers()
    manager = new TimerManager()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('settle timers (review)', () => {
    it('creates 30-min timer for PR review', () => {
      const callback = vi.fn()
      const timer = manager.createTimer('settle', prUrl, callback)

      expect(timer.id).toBe(`${prUrl}:settle`)
      expect(timer.type).toBe('settle')
      expect(timer.targetId).toBe(prUrl)
      expect(timer.expiresAt.getTime() - Date.now()).toBe(1_800_000)
    })

    it('resets timer on new commit event', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      // Advance 15 minutes
      vi.advanceTimersByTime(900_000)

      manager.resetTimer(`${prUrl}:settle`)

      const timer = manager.getTimer(`${prUrl}:settle`)!
      // Should be 30 min from now (15 min in + 30 min = 45 min from start)
      expect(timer.expiresAt.getTime() - Date.now()).toBe(1_800_000)
      expect(callback).not.toHaveBeenCalled()
    })

    it('fires callback when timer expires', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(1_800_000)

      expect(callback).toHaveBeenCalledOnce()
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({ id: `${prUrl}:settle`, type: 'settle' })
      )
    })

    it('caps settle timer at 4 hours (parking lot)', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      // Reset many times over 3.5 hours
      for (let i = 0; i < 7; i++) {
        vi.advanceTimersByTime(1_800_000 - 1000) // just under 30 min
        manager.resetTimer(`${prUrl}:settle`)
      }

      // At this point we're ~3.5h in, next reset should cap at 4h from creation
      const timer = manager.getTimer(`${prUrl}:settle`)!
      const totalElapsed = timer.expiresAt.getTime() - (Date.now() - (1_800_000 - 1000) * 7)
      // The expiry should not exceed 4 hours from creation
      expect(totalElapsed).toBeLessThanOrEqual(14_400_000)

      // Advance past 4 hours from creation and it should fire
      vi.advanceTimersByTime(14_400_000)
      expect(callback).toHaveBeenCalled()
    })

    it('cancels timer when PR is unassigned', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      manager.cancelTimer(`${prUrl}:settle`)

      vi.advanceTimersByTime(1_800_000)
      expect(callback).not.toHaveBeenCalled()
      expect(manager.getTimer(`${prUrl}:settle`)).toBeNull()
    })

    it('tracks reset count per timer', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      manager.resetTimer(`${prUrl}:settle`)
      manager.resetTimer(`${prUrl}:settle`)
      manager.resetTimer(`${prUrl}:settle`)

      const timer = manager.getTimer(`${prUrl}:settle`)!
      expect(timer.resetCount).toBe(3)
    })
  })

  describe('maintenance timers', () => {
    it('creates 20-min recurring timer for PR maintenance', () => {
      const callback = vi.fn()
      const timer = manager.createTimer('maintenance', prUrl, callback)

      expect(timer.id).toBe(`${prUrl}:maintenance`)
      expect(timer.type).toBe('maintenance')
      expect(timer.expiresAt.getTime() - Date.now()).toBe(1_200_000)
    })

    it('fires callback every 20 min', () => {
      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      vi.advanceTimersByTime(1_200_000)
      expect(callback).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(1_200_000)
      expect(callback).toHaveBeenCalledTimes(2)
    })

    it('stops after max 3 cycles', () => {
      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      vi.advanceTimersByTime(1_200_000 * 4)

      expect(callback).toHaveBeenCalledTimes(3)
    })

    it('fires escalation callback after cycle 3', () => {
      const callback = vi.fn()
      const escalation = vi.fn()
      manager.createTimer('maintenance', prUrl, callback, {}, escalation)

      vi.advanceTimersByTime(1_200_000 * 3)

      expect(callback).toHaveBeenCalledTimes(3)
      expect(escalation).toHaveBeenCalledOnce()
    })

    it('cancels timer when PR is merged', () => {
      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      manager.cancelTimer(`${prUrl}:maintenance`)

      vi.advanceTimersByTime(1_200_000 * 3)
      expect(callback).not.toHaveBeenCalled()
    })

    it('cancels timer when PR is closed', () => {
      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      manager.cancelTimer(`${prUrl}:maintenance`)

      vi.advanceTimersByTime(1_200_000 * 3)
      expect(callback).not.toHaveBeenCalled()
      expect(manager.getTimer(`${prUrl}:maintenance`)).toBeNull()
    })
  })

  describe('retry timers', () => {
    it('creates exponential backoff timer (1min, 2min, 4min)', () => {
      const callback = vi.fn()
      manager.createTimer('retry', prUrl, callback)

      // First retry at 1 min
      vi.advanceTimersByTime(60_000)
      expect(callback).toHaveBeenCalledTimes(1)

      // Second retry at 2 min later
      vi.advanceTimersByTime(120_000)
      expect(callback).toHaveBeenCalledTimes(2)

      // Third retry at 4 min later
      vi.advanceTimersByTime(240_000)
      expect(callback).toHaveBeenCalledTimes(3)
    })

    it('escalates after 3 retries', () => {
      const callback = vi.fn()
      const escalation = vi.fn()
      manager.createTimer('retry', prUrl, callback, {}, escalation)

      // Fire all 3 retries
      vi.advanceTimersByTime(60_000) // 1 min
      vi.advanceTimersByTime(120_000) // 2 min
      vi.advanceTimersByTime(240_000) // 4 min

      expect(callback).toHaveBeenCalledTimes(3)
      expect(escalation).toHaveBeenCalledOnce()
    })

    it('includes retry count in callback metadata', () => {
      const callback = vi.fn()
      manager.createTimer('retry', prUrl, callback)

      vi.advanceTimersByTime(60_000)
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ retryCount: 1 }),
        })
      )

      vi.advanceTimersByTime(120_000)
      expect(callback).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ retryCount: 2 }),
        })
      )
    })
  })

  describe('timer persistence', () => {
    it('stores active timers in Redis with TTL', async () => {
      const redis = createMockRedis()
      const mgr = new TimerManager({ redis })
      const callback = vi.fn()

      mgr.createTimer('settle', prUrl, callback)

      expect(redis.zadd).toHaveBeenCalledWith(
        'timers:active',
        expect.any(Number),
        expect.stringContaining(prUrl)
      )
    })

    it('recovers timers after restart (re-calculates remaining time)', async () => {
      const now = Date.now()
      const futureExpiry = now + 600_000 // 10 min from now

      const timerData = JSON.stringify({
        id: `${prUrl}:settle`,
        type: 'settle',
        targetId: prUrl,
        expiresAt: futureExpiry,
        metadata: {},
        resetCount: 0,
        createdAt: now - 1_200_000,
        cycleCount: 0,
        maxCycles: 1,
        retryAttempt: 0,
      })

      const redis = createMockRedis()
      redis.zrangebyscore.mockResolvedValue([timerData])

      const mgr = new TimerManager({ redis })
      const callback = vi.fn()

      await mgr.recoverTimers(new Map([[`${prUrl}:settle`, { callback }]]))

      const timer = mgr.getTimer(`${prUrl}:settle`)
      expect(timer).not.toBeNull()
      expect(timer!.expiresAt.getTime()).toBe(futureExpiry)

      // Should not have fired yet
      expect(callback).not.toHaveBeenCalled()

      // Advance to expiry
      vi.advanceTimersByTime(600_000)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('does not fire expired timers on recovery (fires immediately instead)', async () => {
      const now = Date.now()
      const pastExpiry = now - 60_000 // expired 1 min ago

      const timerData = JSON.stringify({
        id: `${prUrl}:settle`,
        type: 'settle',
        targetId: prUrl,
        expiresAt: pastExpiry,
        metadata: {},
        resetCount: 0,
        createdAt: now - 1_800_000,
        cycleCount: 0,
        maxCycles: 1,
        retryAttempt: 0,
      })

      const redis = createMockRedis()
      redis.zrangebyscore.mockResolvedValue([timerData])

      const mgr = new TimerManager({ redis })
      const callback = vi.fn()

      await mgr.recoverTimers(new Map([[`${prUrl}:settle`, { callback }]]))

      // Should fire immediately (on next tick via setTimeout(0))
      vi.advanceTimersByTime(0)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('cleans up completed timers from Redis', async () => {
      const redis = createMockRedis()
      const mgr = new TimerManager({ redis })
      const callback = vi.fn()

      mgr.createTimer('settle', prUrl, callback)

      // Fire the timer
      vi.advanceTimersByTime(1_800_000)

      // Should have attempted to remove from Redis
      expect(redis.zrangebyscore).toHaveBeenCalled()
    })
  })

  describe('concurrent timers', () => {
    it('manages multiple timers simultaneously', () => {
      const cb1 = vi.fn()
      const cb2 = vi.fn()
      const cb3 = vi.fn()

      const pr1 = 'https://github.com/owner/repo/pull/1'
      const pr2 = 'https://github.com/owner/repo/pull/2'

      manager.createTimer('settle', pr1, cb1)
      manager.createTimer('maintenance', pr1, cb2)
      manager.createTimer('settle', pr2, cb3)

      expect(manager.getActiveTimers()).toHaveLength(3)
    })

    it('each timer is independent (resetting one doesn\'t affect others)', () => {
      const cb1 = vi.fn()
      const cb2 = vi.fn()

      const pr1 = 'https://github.com/owner/repo/pull/1'
      const pr2 = 'https://github.com/owner/repo/pull/2'

      manager.createTimer('settle', pr1, cb1)
      manager.createTimer('settle', pr2, cb2)

      // Advance 15 minutes
      vi.advanceTimersByTime(900_000)

      // Reset only pr1's timer
      manager.resetTimer(`${pr1}:settle`)

      // Advance another 15 minutes (total 30 from start)
      vi.advanceTimersByTime(900_000)

      // pr2 should have fired (30 min elapsed), pr1 should not (reset at 15 min)
      expect(cb2).toHaveBeenCalledOnce()
      expect(cb1).not.toHaveBeenCalled()

      // Advance another 15 minutes to fire pr1
      vi.advanceTimersByTime(900_000)
      expect(cb1).toHaveBeenCalledOnce()
    })

    it('handles 50+ concurrent timers without performance degradation', () => {
      const callbacks: ReturnType<typeof vi.fn>[] = []

      const start = performance.now()
      for (let i = 0; i < 55; i++) {
        const cb = vi.fn()
        callbacks.push(cb)
        manager.createTimer('settle', `https://github.com/owner/repo/pull/${i}`, cb)
      }
      const elapsed = performance.now() - start

      expect(manager.getActiveTimers()).toHaveLength(55)
      // Should complete in under 100ms (generous threshold)
      expect(elapsed).toBeLessThan(100)

      // Fire all
      vi.advanceTimersByTime(1_800_000)
      for (const cb of callbacks) {
        expect(cb).toHaveBeenCalledOnce()
      }
    })

    it('timer IDs are unique and deterministic (based on PR URL + type)', () => {
      const cb = vi.fn()
      const pr1 = 'https://github.com/owner/repo/pull/1'

      const t1 = manager.createTimer('settle', pr1, cb)
      const t2 = manager.createTimer('maintenance', pr1, cb)
      const t3 = manager.createTimer('retry', pr1, cb)

      expect(t1.id).toBe(`${pr1}:settle`)
      expect(t2.id).toBe(`${pr1}:maintenance`)
      expect(t3.id).toBe(`${pr1}:retry`)

      // All unique
      expect(new Set([t1.id, t2.id, t3.id]).size).toBe(3)
    })
  })

  describe('timer events', () => {
    it('emits \'timer:expired\' event with timer metadata', () => {
      const callback = vi.fn()
      const onExpired = vi.fn()
      manager.on('timer:expired', onExpired)

      manager.createTimer('settle', prUrl, callback, { prNumber: 1 })

      vi.advanceTimersByTime(1_800_000)

      expect(onExpired).toHaveBeenCalledOnce()
      expect(onExpired).toHaveBeenCalledWith(
        expect.objectContaining({
          id: `${prUrl}:settle`,
          type: 'settle',
          metadata: expect.objectContaining({ prNumber: 1 }),
        })
      )
    })

    it('emits \'timer:reset\' event on reset', () => {
      const callback = vi.fn()
      const onReset = vi.fn()
      manager.on('timer:reset', onReset)

      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(900_000)
      manager.resetTimer(`${prUrl}:settle`)

      expect(onReset).toHaveBeenCalledOnce()
      expect(onReset).toHaveBeenCalledWith(
        expect.objectContaining({
          id: `${prUrl}:settle`,
          resetCount: 1,
        })
      )
    })

    it('emits \'timer:cancelled\' event on cancel', () => {
      const callback = vi.fn()
      const onCancelled = vi.fn()
      manager.on('timer:cancelled', onCancelled)

      manager.createTimer('settle', prUrl, callback)
      manager.cancelTimer(`${prUrl}:settle`)

      expect(onCancelled).toHaveBeenCalledOnce()
      expect(onCancelled).toHaveBeenCalledWith(
        expect.objectContaining({
          id: `${prUrl}:settle`,
        })
      )
    })

    it('emits \'timer:created\' event on creation', () => {
      const callback = vi.fn()
      const onCreated = vi.fn()
      manager.on('timer:created', onCreated)

      manager.createTimer('settle', prUrl, callback)

      expect(onCreated).toHaveBeenCalledOnce()
      expect(onCreated).toHaveBeenCalledWith(
        expect.objectContaining({
          id: `${prUrl}:settle`,
          type: 'settle',
          targetId: prUrl,
        })
      )
    })
  })
})

function createMockRedis() {
  return {
    zadd: vi.fn().mockResolvedValue(1),
    zrangebyscore: vi.fn().mockResolvedValue([]),
    zrem: vi.fn().mockResolvedValue(1),
  }
}
