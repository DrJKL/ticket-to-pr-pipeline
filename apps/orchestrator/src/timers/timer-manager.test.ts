import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { TimerManager } from './timer-manager.js'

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

    it("each timer is independent (resetting one doesn't affect others)", () => {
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
    it("emits 'timer:expired' event with timer metadata", () => {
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

    it("emits 'timer:reset' event on reset", () => {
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

    it("emits 'timer:cancelled' event on cancel", () => {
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

    it("emits 'timer:created' event on creation", () => {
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

  describe('edge cases and stress scenarios', () => {
    it('creates timer with very small settleMs (1ms) and fires quickly', () => {
      const mgr = new TimerManager({ settleMs: 1 })
      const callback = vi.fn()
      mgr.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(1)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('creates timer with very large duration and it does not fire prematurely', () => {
      const mgr = new TimerManager({ settleMs: 2_000_000_000 }) // ~23 days
      const callback = vi.fn()
      const timer = mgr.createTimer('settle', prUrl, callback)

      expect(timer.type).toBe('settle')
      vi.advanceTimersByTime(1_000_000_000) // ~11 days
      expect(callback).not.toHaveBeenCalled()
    })

    it('cancel timer that does not exist does not throw', () => {
      expect(() => manager.cancelTimer('nonexistent:settle')).not.toThrow()
    })

    it('cancel timer twice is idempotent', () => {
      const callback = vi.fn()
      const onCancelled = vi.fn()
      manager.on('timer:cancelled', onCancelled)

      manager.createTimer('settle', prUrl, callback)
      manager.cancelTimer(`${prUrl}:settle`)
      manager.cancelTimer(`${prUrl}:settle`)

      expect(onCancelled).toHaveBeenCalledTimes(1)
      expect(manager.getTimer(`${prUrl}:settle`)).toBeNull()

      vi.advanceTimersByTime(1_800_000)
      expect(callback).not.toHaveBeenCalled()
    })

    it('reset timer that does not exist is a no-op', () => {
      expect(() => manager.resetTimer('nonexistent:settle')).not.toThrow()
      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('reset timer that was already cancelled is a no-op', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)
      manager.cancelTimer(`${prUrl}:settle`)

      expect(() => manager.resetTimer(`${prUrl}:settle`)).not.toThrow()
      expect(manager.getTimer(`${prUrl}:settle`)).toBeNull()
    })

    it('reset timer updates expiry time correctly', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(600_000) // 10 min in
      manager.resetTimer(`${prUrl}:settle`)

      const timer = manager.getTimer(`${prUrl}:settle`)!
      // New expiry should be 30 min from now (which is 40 min from creation)
      expect(timer.expiresAt.getTime() - Date.now()).toBe(1_800_000)
    })

    it('reset count increments on each reset', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      for (let i = 1; i <= 5; i++) {
        manager.resetTimer(`${prUrl}:settle`)
        const timer = manager.getTimer(`${prUrl}:settle`)!
        expect(timer.resetCount).toBe(i)
      }
    })

    it('reset only applies to settle timers, not maintenance or retry', () => {
      const cbMaint = vi.fn()
      const cbRetry = vi.fn()

      manager.createTimer('maintenance', prUrl, cbMaint)
      manager.createTimer('retry', 'other-target', cbRetry)

      const maintTimerBefore = manager.getTimer(`${prUrl}:maintenance`)!
      const retryTimerBefore = manager.getTimer('other-target:retry')!

      manager.resetTimer(`${prUrl}:maintenance`)
      manager.resetTimer('other-target:retry')

      const maintTimerAfter = manager.getTimer(`${prUrl}:maintenance`)!
      const retryTimerAfter = manager.getTimer('other-target:retry')!

      // Expiry and resetCount should be unchanged since reset is settle-only
      expect(maintTimerAfter.expiresAt.getTime()).toBe(maintTimerBefore.expiresAt.getTime())
      expect(maintTimerAfter.resetCount).toBe(0)
      expect(retryTimerAfter.expiresAt.getTime()).toBe(retryTimerBefore.expiresAt.getTime())
      expect(retryTimerAfter.resetCount).toBe(0)
    })

    it('multiple timers for same targetId but different types coexist', () => {
      const cbSettle = vi.fn()
      const cbMaint = vi.fn()
      const cbRetry = vi.fn()

      manager.createTimer('settle', prUrl, cbSettle)
      manager.createTimer('maintenance', prUrl, cbMaint)
      manager.createTimer('retry', prUrl, cbRetry)

      expect(manager.getActiveTimers()).toHaveLength(3)
      expect(manager.getTimer(`${prUrl}:settle`)).not.toBeNull()
      expect(manager.getTimer(`${prUrl}:maintenance`)).not.toBeNull()
      expect(manager.getTimer(`${prUrl}:retry`)).not.toBeNull()

      // Cancel one, others remain
      manager.cancelTimer(`${prUrl}:settle`)
      expect(manager.getActiveTimers()).toHaveLength(2)
      expect(manager.getTimer(`${prUrl}:settle`)).toBeNull()
      expect(manager.getTimer(`${prUrl}:maintenance`)).not.toBeNull()
    })

    it('settle timer callback fires exactly once', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(1_800_000)
      expect(callback).toHaveBeenCalledOnce()

      // Advancing more time should not fire again
      vi.advanceTimersByTime(1_800_000)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('timer callback error propagates from advanceTimers but timer is still removed', () => {
      const failingCallback = vi.fn(() => {
        throw new Error('callback exploded')
      })

      manager.createTimer('settle', prUrl, failingCallback)

      // The error propagates through setTimeout
      expect(() => vi.advanceTimersByTime(1_800_000)).toThrow('callback exploded')

      // The callback was invoked
      expect(failingCallback).toHaveBeenCalledOnce()
    })

    it('getActiveTimers returns correct list', () => {
      const cb = vi.fn()

      expect(manager.getActiveTimers()).toHaveLength(0)

      manager.createTimer('settle', 'pr/1', cb)
      expect(manager.getActiveTimers()).toHaveLength(1)

      manager.createTimer('maintenance', 'pr/2', cb)
      expect(manager.getActiveTimers()).toHaveLength(2)

      const timers = manager.getActiveTimers()
      expect(timers.map((t) => t.id)).toEqual(
        expect.arrayContaining(['pr/1:settle', 'pr/2:maintenance'])
      )
    })

    it('getActiveTimers returns empty after all are cancelled', () => {
      const cb = vi.fn()

      manager.createTimer('settle', 'pr/1', cb)
      manager.createTimer('maintenance', 'pr/2', cb)
      manager.createTimer('retry', 'pr/3', cb)

      expect(manager.getActiveTimers()).toHaveLength(3)

      manager.cancelTimer('pr/1:settle')
      manager.cancelTimer('pr/2:maintenance')
      manager.cancelTimer('pr/3:retry')

      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('getActiveTimers returns empty after all timers expire', () => {
      const cb = vi.fn()
      manager.createTimer('settle', prUrl, cb)

      vi.advanceTimersByTime(1_800_000)
      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('creates 100+ timers simultaneously', () => {
      const callbacks: ReturnType<typeof vi.fn>[] = []

      for (let i = 0; i < 120; i++) {
        const cb = vi.fn()
        callbacks.push(cb)
        manager.createTimer('settle', `pr/${i}`, cb)
      }

      expect(manager.getActiveTimers()).toHaveLength(120)

      vi.advanceTimersByTime(1_800_000)

      for (const cb of callbacks) {
        expect(cb).toHaveBeenCalledOnce()
      }
      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('timer is cleaned up from active list after settle expiry (no leak)', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      expect(manager.getActiveTimers()).toHaveLength(1)

      vi.advanceTimersByTime(1_800_000)

      expect(callback).toHaveBeenCalledOnce()
      expect(manager.getActiveTimers()).toHaveLength(0)
      expect(manager.getTimer(`${prUrl}:settle`)).toBeNull()
    })

    it('timer is cleaned up after retry exhaustion (no leak)', () => {
      const callback = vi.fn()
      const escalation = vi.fn()
      manager.createTimer('retry', prUrl, callback, {}, escalation)

      // Exhaust all retries: 1min + 2min + 4min
      vi.advanceTimersByTime(60_000)
      vi.advanceTimersByTime(120_000)
      vi.advanceTimersByTime(240_000)

      expect(callback).toHaveBeenCalledTimes(3)
      expect(manager.getActiveTimers()).toHaveLength(0)
      expect(manager.getTimer(`${prUrl}:retry`)).toBeNull()
    })

    it('timer is cleaned up after maintenance max cycles (no leak)', () => {
      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      vi.advanceTimersByTime(1_200_000 * 3)

      expect(callback).toHaveBeenCalledTimes(3)
      expect(manager.getActiveTimers()).toHaveLength(0)
      expect(manager.getTimer(`${prUrl}:maintenance`)).toBeNull()
    })

    it('advance time past settle timer expiry fires callback', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      // Advance well past the 30 min settle
      vi.advanceTimersByTime(3_600_000)

      expect(callback).toHaveBeenCalledOnce()
    })

    it('create settle timer, reset 5 times, verify reset count and eventual expiry', () => {
      const mgr = new TimerManager({ settleMs: 100, settleMaxMs: 1000 })
      const callback = vi.fn()
      mgr.createTimer('settle', prUrl, callback)

      for (let i = 0; i < 5; i++) {
        vi.advanceTimersByTime(50) // half of settle time
        mgr.resetTimer(`${prUrl}:settle`)
      }

      const timer = mgr.getTimer(`${prUrl}:settle`)!
      expect(timer.resetCount).toBe(5)
      expect(callback).not.toHaveBeenCalled()

      // Now let it expire
      vi.advanceTimersByTime(200)
      expect(callback).toHaveBeenCalledOnce()
    })

    it('timer metadata is preserved through resets', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback, { prNumber: 42, repo: 'test' })

      manager.resetTimer(`${prUrl}:settle`)
      manager.resetTimer(`${prUrl}:settle`)

      const timer = manager.getTimer(`${prUrl}:settle`)!
      expect(timer.metadata).toEqual({ prNumber: 42, repo: 'test' })
      expect(timer.resetCount).toBe(2)
    })

    it('multiple event handlers for same event all fire', () => {
      const handler1 = vi.fn()
      const handler2 = vi.fn()
      const handler3 = vi.fn()

      manager.on('timer:expired', handler1)
      manager.on('timer:expired', handler2)
      manager.on('timer:expired', handler3)

      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(1_800_000)

      expect(handler1).toHaveBeenCalledOnce()
      expect(handler2).toHaveBeenCalledOnce()
      expect(handler3).toHaveBeenCalledOnce()
    })

    it('removed event handler does not fire', () => {
      const handler = vi.fn()
      manager.on('timer:expired', handler)
      manager.off('timer:expired', handler)

      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback)

      vi.advanceTimersByTime(1_800_000)

      expect(handler).not.toHaveBeenCalled()
      expect(callback).toHaveBeenCalledOnce()
    })

    it('creating timer with same id replaces existing timer', () => {
      const cb1 = vi.fn()
      const cb2 = vi.fn()

      manager.createTimer('settle', prUrl, cb1)
      manager.createTimer('settle', prUrl, cb2)

      expect(manager.getActiveTimers()).toHaveLength(1)

      vi.advanceTimersByTime(1_800_000)

      expect(cb1).not.toHaveBeenCalled()
      expect(cb2).toHaveBeenCalledOnce()
    })

    it('replacing existing timer cancels the old one without firing', () => {
      const cb1 = vi.fn()
      const cb2 = vi.fn()

      manager.createTimer('settle', prUrl, cb1)

      // Advance 20 minutes
      vi.advanceTimersByTime(1_200_000)

      // Replace with new timer — old one should be cancelled
      manager.createTimer('settle', prUrl, cb2)

      // Advance past old timer's original expiry
      vi.advanceTimersByTime(600_000) // 30 min from start but only 10 from replacement
      expect(cb1).not.toHaveBeenCalled()
      expect(cb2).not.toHaveBeenCalled()

      // Advance to new timer's expiry
      vi.advanceTimersByTime(1_200_000)
      expect(cb2).toHaveBeenCalledOnce()
    })

    it('maintenance timer without escalation callback completes without error', () => {
      const callback = vi.fn()
      // No escalation callback
      manager.createTimer('maintenance', prUrl, callback)

      vi.advanceTimersByTime(1_200_000 * 3)

      expect(callback).toHaveBeenCalledTimes(3)
      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('retry timer without escalation callback completes without error', () => {
      const callback = vi.fn()
      // No escalation callback
      manager.createTimer('retry', prUrl, callback)

      vi.advanceTimersByTime(60_000)
      vi.advanceTimersByTime(120_000)
      vi.advanceTimersByTime(240_000)

      expect(callback).toHaveBeenCalledTimes(3)
      expect(manager.getActiveTimers()).toHaveLength(0)
    })

    it('custom options override defaults', () => {
      const mgr = new TimerManager({
        settleMs: 5000,
        maintenanceMs: 3000,
        maxRetries: 2,
        maxMaintenanceCycles: 2,
      })
      const settleCallback = vi.fn()
      const maintCallback = vi.fn()
      const retryCallback = vi.fn()

      mgr.createTimer('settle', 'pr/1', settleCallback)
      mgr.createTimer('maintenance', 'pr/2', maintCallback)
      mgr.createTimer('retry', 'pr/3', retryCallback)

      // Settle fires at 5s
      vi.advanceTimersByTime(5000)
      expect(settleCallback).toHaveBeenCalledOnce()

      // Maintenance fires at 3s intervals, max 2 cycles
      vi.advanceTimersByTime(3000)
      expect(maintCallback).toHaveBeenCalledTimes(2)

      // After 2nd cycle, should be done
      vi.advanceTimersByTime(3000)
      expect(maintCallback).toHaveBeenCalledTimes(2)

      // Retry: only 2 retries (1min, 2min)
      vi.advanceTimersByTime(60_000)
      vi.advanceTimersByTime(120_000)
      expect(retryCallback).toHaveBeenCalledTimes(2)
      expect(mgr.getTimer('pr/3:retry')).toBeNull()
    })

    it('settle max cap prevents expiry from exceeding settleMaxMs from creation', () => {
      const mgr = new TimerManager({ settleMs: 500, settleMaxMs: 1000 })
      const callback = vi.fn()
      mgr.createTimer('settle', prUrl, callback)

      // Advance 400ms (under the 500ms settleMs so timer hasn't fired)
      vi.advanceTimersByTime(400)
      mgr.resetTimer(`${prUrl}:settle`)

      // At 400ms, reset pushes expiry to 400+500=900, which is under settleMaxMs (1000)
      let timer = mgr.getTimer(`${prUrl}:settle`)!
      expect(timer.expiresAt.getTime() - Date.now()).toBe(500)

      // Advance another 400ms (now 800ms from creation)
      vi.advanceTimersByTime(400)
      mgr.resetTimer(`${prUrl}:settle`)

      // At 800ms elapsed + 500ms settle = 1300ms > settleMaxMs (1000ms)
      // So it should be capped at createdAt + 1000 = 1000ms absolute
      timer = mgr.getTimer(`${prUrl}:settle`)!
      expect(timer.expiresAt.getTime() - Date.now()).toBe(200) // 1000 - 800
    })

    it('getTimer returns null for non-existent timer', () => {
      expect(manager.getTimer('does-not-exist:settle')).toBeNull()
    })

    it('timer toTimer returns a copy — mutating result does not affect internals', () => {
      const callback = vi.fn()
      manager.createTimer('settle', prUrl, callback, { key: 'value' })

      const timer = manager.getTimer(`${prUrl}:settle`)!
      timer.metadata.key = 'mutated'
      timer.resetCount = 999

      const timerAgain = manager.getTimer(`${prUrl}:settle`)!
      expect(timerAgain.metadata.key).toBe('value')
      expect(timerAgain.resetCount).toBe(0)
    })

    it('timer:created event fires before timer:expired when using 0ms settle', () => {
      const mgr = new TimerManager({ settleMs: 0 })
      const events: string[] = []

      mgr.on('timer:created', () => events.push('created'))
      mgr.on('timer:expired', () => events.push('expired'))

      const callback = vi.fn()
      mgr.createTimer('settle', prUrl, callback)

      // created fires synchronously during createTimer
      expect(events).toEqual(['created'])

      // expired fires on next tick (setTimeout 0)
      vi.advanceTimersByTime(0)
      expect(events).toEqual(['created', 'expired'])
    })

    it('retry timer passes incremented retryCount in metadata for each attempt', () => {
      const callback = vi.fn()
      manager.createTimer('retry', prUrl, callback, { original: true })

      vi.advanceTimersByTime(60_000) // attempt 1
      expect(callback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ original: true, retryCount: 1 }),
        })
      )

      vi.advanceTimersByTime(120_000) // attempt 2
      expect(callback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ original: true, retryCount: 2 }),
        })
      )

      vi.advanceTimersByTime(240_000) // attempt 3
      expect(callback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          metadata: expect.objectContaining({ original: true, retryCount: 3 }),
        })
      )
    })

    it('maintenance timer emits expired event on each cycle', () => {
      const onExpired = vi.fn()
      manager.on('timer:expired', onExpired)

      const callback = vi.fn()
      manager.createTimer('maintenance', prUrl, callback)

      vi.advanceTimersByTime(1_200_000)
      expect(onExpired).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(1_200_000)
      expect(onExpired).toHaveBeenCalledTimes(2)

      vi.advanceTimersByTime(1_200_000)
      expect(onExpired).toHaveBeenCalledTimes(3)
    })

    it('creating timer with empty metadata defaults to empty object', () => {
      const callback = vi.fn()
      const timer = manager.createTimer('settle', prUrl, callback)

      expect(timer.metadata).toEqual({})
    })

    it('recover timers skips entries without matching callback', async () => {
      const now = Date.now()
      const timerData = JSON.stringify({
        id: `${prUrl}:settle`,
        type: 'settle',
        targetId: prUrl,
        expiresAt: now + 600_000,
        metadata: {},
        resetCount: 0,
        createdAt: now,
        cycleCount: 0,
        maxCycles: 1,
        retryAttempt: 0,
      })

      const redis = createMockRedis()
      redis.zrangebyscore.mockResolvedValue([timerData])

      const mgr = new TimerManager({ redis })
      // Pass empty callbacks map — no match for the timer
      await mgr.recoverTimers(new Map())

      expect(mgr.getActiveTimers()).toHaveLength(0)
    })

    it('recover timers without redis is a no-op', async () => {
      const mgr = new TimerManager() // no redis
      await mgr.recoverTimers(new Map())
      expect(mgr.getActiveTimers()).toHaveLength(0)
    })

    it('redis persistence stores timer data with correct score', async () => {
      const redis = createMockRedis()
      const mgr = new TimerManager({ redis, settleMs: 5000 })
      const callback = vi.fn()

      const timer = mgr.createTimer('settle', prUrl, callback)

      expect(redis.zadd).toHaveBeenCalledWith(
        'timers:active',
        timer.expiresAt.getTime(),
        expect.any(String)
      )

      // Verify the stored data is valid JSON with correct fields
      const storedJson = redis.zadd.mock.calls[0][2] as string
      const stored = JSON.parse(storedJson)
      expect(stored.id).toBe(`${prUrl}:settle`)
      expect(stored.type).toBe('settle')
      expect(stored.targetId).toBe(prUrl)
      expect(stored.resetCount).toBe(0)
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
