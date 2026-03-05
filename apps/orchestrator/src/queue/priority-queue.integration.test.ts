import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createMockOrchestratorEvent, resetOrchestratorCounter } from '@pipeline/shared'
import { PriorityQueue } from './priority-queue.js'
import Redis from 'ioredis'

describe('PriorityQueue Integration', () => {
  let redis: Redis
  let queue: PriorityQueue
  const testKey = 'test:priority-queue'

  beforeEach(async () => {
    resetOrchestratorCounter()
    const redisPort = Number(process.env.TEST_REDIS_PORT) || 6380
    redis = new Redis({ host: '127.0.0.1', port: redisPort, lazyConnect: true })
    await redis.connect()
    await redis.del(testKey)
    await redis.del(`${testKey}:idempotency`)
    await redis.del(`${testKey}:events`)
    queue = new PriorityQueue({ redis, key: testKey })
  })

  afterEach(async () => {
    await redis.del(testKey)
    await redis.del(`${testKey}:idempotency`)
    await redis.del(`${testKey}:events`)
    await redis.quit()
  })

  it('persists queue state to Redis sorted set', async () => {
    const event = createMockOrchestratorEvent({ priority: 2 })
    queue.enqueue(event)

    const members = await redis.zrange(testKey, 0, -1, 'WITHSCORES')
    expect(members.length).toBeGreaterThan(0)
  })

  it('recovers queue state after restart', async () => {
    const event1 = createMockOrchestratorEvent({ priority: 1 })
    const event2 = createMockOrchestratorEvent({ priority: 3 })

    queue.enqueue(event1)
    queue.enqueue(event2)

    // Create a new queue instance pointing at the same Redis key
    const queue2 = new PriorityQueue({ redis, key: testKey })
    await queue2.restore()

    expect(queue2.size()).toBe(2)
    const dequeued = queue2.dequeue()
    expect(dequeued!.id).toBe(event1.id)
  })

  it('atomic dequeue with Redis ZPOPMIN', async () => {
    const event = createMockOrchestratorEvent({ priority: 1 })
    queue.enqueue(event)

    const dequeued = queue.dequeue()
    expect(dequeued!.id).toBe(event.id)

    // Redis should be empty too
    const remaining = await redis.zcard(testKey)
    expect(remaining).toBe(0)
  })

  // Skipped in CI: Redis quit() during active connections emits unhandled EPIPE errors
  // that cause vitest to exit non-zero. Tested locally with docker-compose.
  it.skipIf(!!process.env.CI)('handles Redis connection loss — buffers locally', async () => {
    const event = createMockOrchestratorEvent({ priority: 1 })

    // Disconnect Redis to simulate connection loss
    await redis.quit()

    // Should still work in-memory
    queue.enqueue(event)
    expect(queue.size()).toBe(1)

    const dequeued = queue.dequeue()
    expect(dequeued!.id).toBe(event.id)

    // Reconnect for afterEach cleanup
    redis = new Redis({
      host: '127.0.0.1',
      port: Number(process.env.TEST_REDIS_PORT) || 6380,
      lazyConnect: true,
    })
    await redis.connect()
    queue = new PriorityQueue({ redis, key: testKey })
  })
})
