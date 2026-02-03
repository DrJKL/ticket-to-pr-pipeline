import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Redis, Pipeline } from 'ioredis'
import { acquireToken, waitForToken } from './rate-limiter.js'

function createMockPipeline(): Pipeline {
  return {
    zremrangebyscore: vi.fn().mockReturnThis(),
    zcard: vi.fn().mockReturnThis(),
    zadd: vi.fn().mockReturnThis(),
    pexpire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([
      [null, 0], // zremrangebyscore result
      [null, 0], // zcard result (current count)
      [null, 1], // zadd result
      [null, 1], // pexpire result
    ]),
  } as unknown as Pipeline
}

function createMockRedis(pipeline: Pipeline): Redis {
  return {
    pipeline: vi.fn().mockReturnValue(pipeline),
    zrem: vi.fn().mockResolvedValue(1),
    zrange: vi.fn().mockResolvedValue([]),
  } as unknown as Redis
}

describe('acquireToken', () => {
  let mockPipeline: Pipeline
  let mockRedis: Redis

  beforeEach(() => {
    vi.clearAllMocks()
    mockPipeline = createMockPipeline()
    mockRedis = createMockRedis(mockPipeline)
  })

  it('returns allowed when under rate limit', async () => {
    const result = await acquireToken(mockRedis)

    expect(result.allowed).toBe(true)
    expect(result.waitMs).toBe(0)
  })

  it('executes pipeline with correct commands', async () => {
    await acquireToken(mockRedis)

    expect(mockPipeline.zremrangebyscore).toHaveBeenCalled()
    expect(mockPipeline.zcard).toHaveBeenCalled()
    expect(mockPipeline.zadd).toHaveBeenCalled()
    expect(mockPipeline.pexpire).toHaveBeenCalled()
    expect(mockPipeline.exec).toHaveBeenCalled()
  })

  it('returns not allowed when at rate limit', async () => {
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockResolvedValue([
      [null, 0],
      [null, 3], // At limit (3 requests per second)
      [null, 1],
      [null, 1],
    ])
    ;(mockRedis.zrange as ReturnType<typeof vi.fn>).mockResolvedValue([
      'timestamp-key',
      String(Date.now() - 500),
    ])

    const result = await acquireToken(mockRedis)

    expect(result.allowed).toBe(false)
    expect(result.waitMs).toBeGreaterThanOrEqual(0)
  })

  it('removes added entry when rate limited', async () => {
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockResolvedValue([
      [null, 0],
      [null, 3], // At limit
      [null, 1],
      [null, 1],
    ])

    await acquireToken(mockRedis)

    expect(mockRedis.zrem).toHaveBeenCalled()
  })

  it('returns default wait time when pipeline exec returns null', async () => {
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockResolvedValue(null)

    const result = await acquireToken(mockRedis)

    expect(result.allowed).toBe(false)
    expect(result.waitMs).toBe(1000)
  })

  it('calculates wait time based on oldest timestamp', async () => {
    const now = Date.now()
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockResolvedValue([
      [null, 0],
      [null, 3],
      [null, 1],
      [null, 1],
    ])
    ;(mockRedis.zrange as ReturnType<typeof vi.fn>).mockResolvedValue([
      'key',
      String(now - 200), // 200ms ago
    ])

    const result = await acquireToken(mockRedis)

    expect(result.allowed).toBe(false)
    expect(result.waitMs).toBeGreaterThanOrEqual(700)
    expect(result.waitMs).toBeLessThanOrEqual(900)
  })

  it('returns window ms when no oldest timestamp found', async () => {
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockResolvedValue([
      [null, 0],
      [null, 3],
      [null, 1],
      [null, 1],
    ])
    ;(mockRedis.zrange as ReturnType<typeof vi.fn>).mockResolvedValue([])

    const result = await acquireToken(mockRedis)

    expect(result.allowed).toBe(false)
    expect(result.waitMs).toBe(1000)
  })
})

describe('waitForToken', () => {
  let mockPipeline: Pipeline
  let mockRedis: Redis

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    mockPipeline = createMockPipeline()
    mockRedis = createMockRedis(mockPipeline)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns immediately when token is available', async () => {
    const promise = waitForToken(mockRedis)
    await vi.runAllTimersAsync()
    await promise

    expect(mockRedis.pipeline).toHaveBeenCalledTimes(1)
  })

  it('retries until token is available', async () => {
    let callCount = 0
    ;(mockPipeline.exec as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      callCount++
      if (callCount < 3) {
        return [
          [null, 0],
          [null, 3], // Rate limited
          [null, 1],
          [null, 1],
        ]
      }
      return [
        [null, 0],
        [null, 0], // Under limit
        [null, 1],
        [null, 1],
      ]
    })
    ;(mockRedis.zrange as ReturnType<typeof vi.fn>).mockResolvedValue(['key', String(Date.now())])

    const promise = waitForToken(mockRedis)

    await vi.advanceTimersByTimeAsync(2000)
    await promise

    expect(callCount).toBe(3)
  })
})
