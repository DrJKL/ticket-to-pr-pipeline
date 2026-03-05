import { describe, it, expect, beforeEach } from 'vitest'
import {
  createMockOrchestratorEvent,
  resetOrchestratorCounter,
} from '@pipeline/shared'
import { PriorityQueue } from './priority-queue.js'

describe('PriorityQueue', () => {
  let queue: PriorityQueue

  beforeEach(() => {
    resetOrchestratorCounter()
    queue = new PriorityQueue()
  })

  describe('enqueue', () => {
    it('adds item with priority', () => {
      const event = createMockOrchestratorEvent({ priority: 2 })
      queue.enqueue(event)

      expect(queue.size()).toBe(1)
      const item = queue.peek()
      expect(item).not.toBeNull()
      expect(item!.id).toBe(event.id)
      expect(item!.priority).toBe(2)
    })

    it('assigns monotonic sequence number for FIFO within priority', () => {
      const event1 = createMockOrchestratorEvent({ priority: 3 })
      const event2 = createMockOrchestratorEvent({ priority: 3 })

      queue.enqueue(event1)
      queue.enqueue(event2)

      const first = queue.dequeue()
      const second = queue.dequeue()

      expect(first!.id).toBe(event1.id)
      expect(second!.id).toBe(event2.id)
    })

    it('rejects duplicate items (same idempotency key)', () => {
      const event1 = createMockOrchestratorEvent({ idempotencyKey: 'dup-key' })
      const event2 = createMockOrchestratorEvent({ idempotencyKey: 'dup-key' })

      queue.enqueue(event1)
      const result = queue.enqueue(event2)

      expect(result.accepted).toBe(false)
      expect(result.reason).toMatch(/duplicate/i)
      expect(queue.size()).toBe(1)
    })

    it('returns queue position', () => {
      const event1 = createMockOrchestratorEvent({ priority: 3 })
      const event2 = createMockOrchestratorEvent({ priority: 1 })
      const event3 = createMockOrchestratorEvent({ priority: 3 })

      const r1 = queue.enqueue(event1)
      const r2 = queue.enqueue(event2)
      const r3 = queue.enqueue(event3)

      expect(r1.position).toBe(1)
      // event2 has higher priority so it's now position 1
      expect(r2.position).toBe(1)
      // event3 is priority 3, after event2 (pri 1) and event1 (pri 3 but earlier seq)
      expect(r3.position).toBe(3)
    })
  })

  describe('dequeue', () => {
    it('returns highest priority item first (1 = highest)', () => {
      const low = createMockOrchestratorEvent({ priority: 3 })
      const high = createMockOrchestratorEvent({ priority: 1 })
      const mid = createMockOrchestratorEvent({ priority: 2 })

      queue.enqueue(low)
      queue.enqueue(high)
      queue.enqueue(mid)

      const result = queue.dequeue()
      expect(result!.id).toBe(high.id)
    })

    it('FIFO within same priority level', () => {
      const first = createMockOrchestratorEvent({ priority: 2 })
      const second = createMockOrchestratorEvent({ priority: 2 })
      const third = createMockOrchestratorEvent({ priority: 2 })

      queue.enqueue(first)
      queue.enqueue(second)
      queue.enqueue(third)

      expect(queue.dequeue()!.id).toBe(first.id)
      expect(queue.dequeue()!.id).toBe(second.id)
      expect(queue.dequeue()!.id).toBe(third.id)
    })

    it('returns null when queue is empty', () => {
      expect(queue.dequeue()).toBeNull()
    })

    it('removes item from queue on dequeue', () => {
      const event = createMockOrchestratorEvent()
      queue.enqueue(event)
      expect(queue.size()).toBe(1)

      queue.dequeue()
      expect(queue.size()).toBe(0)
    })
  })

  describe('priority ordering', () => {
    it('review requests (priority 1) before PR fixes (priority 2)', () => {
      const prFix = createMockOrchestratorEvent({ type: 'RE_REVIEW', priority: 2 })
      const review = createMockOrchestratorEvent({ type: 'REVIEW_REQUEST', priority: 1 })

      queue.enqueue(prFix)
      queue.enqueue(review)

      const result = queue.dequeue()
      expect(result!.id).toBe(review.id)
      expect(result!.priority).toBe(1)
    })

    it('PR fixes (priority 2) before new tasks (priority 3)', () => {
      const newTask = createMockOrchestratorEvent({ type: 'NEW_TASK', priority: 3 })
      const prFix = createMockOrchestratorEvent({ type: 'RE_REVIEW', priority: 2 })

      queue.enqueue(newTask)
      queue.enqueue(prFix)

      const result = queue.dequeue()
      expect(result!.id).toBe(prFix.id)
      expect(result!.priority).toBe(2)
    })

    it('within new tasks: high priority Notion tasks before low priority', () => {
      const lowPri = createMockOrchestratorEvent({ type: 'NEW_TASK', priority: 5 })
      const highPri = createMockOrchestratorEvent({ type: 'NEW_TASK', priority: 3 })

      queue.enqueue(lowPri)
      queue.enqueue(highPri)

      const result = queue.dequeue()
      expect(result!.id).toBe(highPri.id)
    })

    it('within same priority: earlier enqueue time wins', () => {
      const earlier = createMockOrchestratorEvent({ priority: 3 })
      const later = createMockOrchestratorEvent({ priority: 3 })

      queue.enqueue(earlier)
      queue.enqueue(later)

      expect(queue.dequeue()!.id).toBe(earlier.id)
      expect(queue.dequeue()!.id).toBe(later.id)
    })
  })

  describe('peek', () => {
    it('returns next item without removing', () => {
      const event = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(event)

      const peeked = queue.peek()
      expect(peeked!.id).toBe(event.id)
      expect(queue.size()).toBe(1)

      const peekedAgain = queue.peek()
      expect(peekedAgain!.id).toBe(event.id)
    })

    it('returns null when empty', () => {
      expect(queue.peek()).toBeNull()
    })
  })

  describe('size', () => {
    it('returns current queue length', () => {
      queue.enqueue(createMockOrchestratorEvent())
      queue.enqueue(createMockOrchestratorEvent())
      queue.enqueue(createMockOrchestratorEvent())

      expect(queue.size()).toBe(3)
    })

    it('returns 0 for empty queue', () => {
      expect(queue.size()).toBe(0)
    })
  })

  describe('remove', () => {
    it('removes specific item by ID', () => {
      const event1 = createMockOrchestratorEvent()
      const event2 = createMockOrchestratorEvent()
      const event3 = createMockOrchestratorEvent()

      queue.enqueue(event1)
      queue.enqueue(event2)
      queue.enqueue(event3)

      const removed = queue.remove(event2.id)
      expect(removed).toBe(true)
      expect(queue.size()).toBe(2)

      // Verify event2 is gone — dequeue should return event1 and event3
      expect(queue.dequeue()!.id).toBe(event1.id)
      expect(queue.dequeue()!.id).toBe(event3.id)
    })

    it('returns false if item not found', () => {
      const result = queue.remove('nonexistent-id')
      expect(result).toBe(false)
    })
  })

  describe('concurrency', () => {
    it('handles concurrent enqueue/dequeue safely', async () => {
      const events = Array.from({ length: 100 }, (_, i) =>
        createMockOrchestratorEvent({ priority: (i % 3) + 1 })
      )

      // Enqueue and dequeue concurrently
      const enqueuePromises = events.map((e) => Promise.resolve(queue.enqueue(e)))
      await Promise.all(enqueuePromises)

      const dequeuePromises = Array.from({ length: 50 }, () =>
        Promise.resolve(queue.dequeue())
      )
      const results = await Promise.all(dequeuePromises)

      // All dequeued items should be non-null
      expect(results.every((r) => r !== null)).toBe(true)
      expect(queue.size()).toBe(50)
    })

    it('no item is dequeued twice', async () => {
      const events = Array.from({ length: 50 }, () =>
        createMockOrchestratorEvent({ priority: 1 })
      )

      for (const e of events) {
        queue.enqueue(e)
      }

      const dequeuePromises = Array.from({ length: 50 }, () =>
        Promise.resolve(queue.dequeue())
      )
      const results = await Promise.all(dequeuePromises)

      const ids = results.map((r) => r!.id)
      const uniqueIds = new Set(ids)
      expect(uniqueIds.size).toBe(50)
    })
  })
})
