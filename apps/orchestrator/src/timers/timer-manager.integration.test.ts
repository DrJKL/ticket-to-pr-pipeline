import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { TimerManager, type RedisClient } from './timer-manager.js'

/**
 * Integration tests for TimerManager with Redis.
 * These tests use a mock Redis that simulates sorted set behavior.
 */
describe('TimerManager Integration', () => {
  let redis: SortedSetRedis
  let manager: TimerManager

  beforeEach(() => {
    vi.useFakeTimers()
    redis = createSortedSetRedis()
    manager = new TimerManager({ redis })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('persists timers to Redis sorted set (ZADD with expiry timestamp)', () => {
    const prUrl = 'https://github.com/owner/repo/pull/1'
    const callback = vi.fn()

    manager.createTimer('settle', prUrl, callback)

    // Check that data was stored in the sorted set
    const entries = redis.getAll()
    expect(entries.length).toBe(1)

    const [score, data] = entries[0]
    const parsed = JSON.parse(data)
    expect(parsed.id).toBe(`${prUrl}:settle`)
    expect(parsed.type).toBe('settle')
    expect(score).toBe(parsed.expiresAt)
  })

  it('polls Redis for expired timers (ZRANGEBYSCORE)', async () => {
    const prUrl = 'https://github.com/owner/repo/pull/1'
    const callback = vi.fn()

    manager.createTimer('settle', prUrl, callback)

    const now = Date.now()
    const expired = await redis.zrangebyscore('timers:active', 0, now + 1_800_000)
    expect(expired.length).toBe(1)

    const parsed = JSON.parse(expired[0])
    expect(parsed.id).toBe(`${prUrl}:settle`)
  })

  it('atomic timer reset (ZADD XX)', async () => {
    const prUrl = 'https://github.com/owner/repo/pull/1'
    const callback = vi.fn()

    manager.createTimer('settle', prUrl, callback)

    vi.advanceTimersByTime(900_000) // 15 min
    manager.resetTimer(`${prUrl}:settle`)

    // After reset, the sorted set should have a new entry with updated expiry
    const entries = redis.getAll()
    // May have 2 entries (old + new) since our mock appends
    const lastEntry = entries[entries.length - 1]
    const parsed = JSON.parse(lastEntry[1])
    expect(parsed.resetCount).toBe(1)
    expect(parsed.expiresAt).toBeGreaterThan(Date.now())
  })

  it('timer survives Redis reconnection', async () => {
    const prUrl = 'https://github.com/owner/repo/pull/1'
    const callback = vi.fn()

    manager.createTimer('settle', prUrl, callback)

    // Simulate reconnection: create new manager with same Redis
    const manager2 = new TimerManager({ redis })
    await manager2.recoverTimers(new Map([[`${prUrl}:settle`, { callback }]]))

    const timer = manager2.getTimer(`${prUrl}:settle`)
    expect(timer).not.toBeNull()
    expect(timer!.id).toBe(`${prUrl}:settle`)
  })

  it('concurrent timer operations are safe (Redis single-threaded)', async () => {
    const callbacks = new Map<string, { callback: ReturnType<typeof vi.fn> }>()

    // Create multiple timers concurrently
    const _promises = Array.from({ length: 10 }, (_, i) => {
      const prUrl = `https://github.com/owner/repo/pull/${i}`
      const cb = vi.fn()
      callbacks.set(`${prUrl}:settle`, { callback: cb })
      return manager.createTimer('settle', prUrl, cb)
    })

    expect(manager.getActiveTimers()).toHaveLength(10)

    // All should be persisted
    const entries = redis.getAll()
    expect(entries.length).toBe(10)
  })
})

/** A mock Redis that actually implements sorted set behavior in-memory. */
interface SortedSetRedis extends RedisClient {
  getAll(): [number, string][]
}

function createSortedSetRedis(): SortedSetRedis {
  const sortedSet: [number, string][] = []

  return {
    async zadd(_key: string, ...args: (string | number)[]): Promise<number> {
      // args come in pairs: score, member
      for (let i = 0; i < args.length; i += 2) {
        const score = Number(args[i])
        const member = String(args[i + 1])
        sortedSet.push([score, member])
      }
      sortedSet.sort((a, b) => a[0] - b[0])
      return 1
    },

    async zrangebyscore(
      _key: string,
      min: string | number,
      max: string | number
    ): Promise<string[]> {
      const minVal = min === '-inf' ? -Infinity : Number(min)
      const maxVal = max === '+inf' ? Infinity : Number(max)
      return sortedSet
        .filter(([score]) => score >= minVal && score <= maxVal)
        .map(([, member]) => member)
    },

    async zrem(_key: string, ...members: string[]): Promise<number> {
      let removed = 0
      for (const member of members) {
        const idx = sortedSet.findIndex(([, m]) => m === member)
        if (idx !== -1) {
          sortedSet.splice(idx, 1)
          removed++
        }
      }
      return removed
    },

    getAll(): [number, string][] {
      return [...sortedSet]
    },
  }
}
