import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockOrchestratorEvent, resetOrchestratorCounter } from '@pipeline/shared'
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

      const dequeuePromises = Array.from({ length: 50 }, () => Promise.resolve(queue.dequeue()))
      const results = await Promise.all(dequeuePromises)

      // All dequeued items should be non-null
      expect(results.every((r) => r !== null)).toBe(true)
      expect(queue.size()).toBe(50)
    })

    it('no item is dequeued twice', async () => {
      const events = Array.from({ length: 50 }, () => createMockOrchestratorEvent({ priority: 1 }))

      for (const e of events) {
        queue.enqueue(e)
      }

      const dequeuePromises = Array.from({ length: 50 }, () => Promise.resolve(queue.dequeue()))
      const results = await Promise.all(dequeuePromises)

      const ids = results.map((r) => r!.id)
      const uniqueIds = new Set(ids)
      expect(uniqueIds.size).toBe(50)
    })
  })

  describe('edge cases and stress tests', () => {
    it('should return null when dequeuing from an empty queue', () => {
      expect(queue.dequeue()).toBeNull()
      expect(queue.dequeue()).toBeNull()
    })

    it('should enqueue and dequeue a single item correctly', () => {
      const event = createMockOrchestratorEvent({ priority: 2 })
      const result = queue.enqueue(event)

      expect(result.accepted).toBe(true)
      expect(result.position).toBe(1)

      const dequeued = queue.dequeue()
      expect(dequeued).not.toBeNull()
      expect(dequeued!.id).toBe(event.id)
      expect(dequeued!.priority).toBe(2)
      expect(queue.size()).toBe(0)
    })

    it('should dequeue 100+ items in correct priority order', () => {
      const events: ReturnType<typeof createMockOrchestratorEvent>[] = []
      for (let i = 0; i < 120; i++) {
        const priority = (i % 5) + 1
        events.push(createMockOrchestratorEvent({ priority }))
      }

      for (const event of events) {
        queue.enqueue(event)
      }

      expect(queue.size()).toBe(120)

      let lastPriority = 0
      for (let i = 0; i < 120; i++) {
        const item = queue.dequeue()
        expect(item).not.toBeNull()
        expect(item!.priority).toBeGreaterThanOrEqual(lastPriority)
        lastPriority = item!.priority
      }

      expect(queue.size()).toBe(0)
    })

    it('should maintain FIFO order for events with equal priority', () => {
      const events = Array.from({ length: 20 }, () => createMockOrchestratorEvent({ priority: 3 }))

      for (const event of events) {
        queue.enqueue(event)
      }

      for (const event of events) {
        const dequeued = queue.dequeue()
        expect(dequeued!.id).toBe(event.id)
      }
    })

    it('should not crash when dequeuing from a fully drained queue', () => {
      const event1 = createMockOrchestratorEvent()
      const event2 = createMockOrchestratorEvent()

      queue.enqueue(event1)
      queue.enqueue(event2)

      queue.dequeue()
      queue.dequeue()

      expect(queue.dequeue()).toBeNull()
      expect(queue.dequeue()).toBeNull()
      expect(queue.size()).toBe(0)
    })

    it('should not remove the item when peeking', () => {
      const event = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(event)

      for (let i = 0; i < 5; i++) {
        const peeked = queue.peek()
        expect(peeked!.id).toBe(event.id)
      }

      expect(queue.size()).toBe(1)
      const dequeued = queue.dequeue()
      expect(dequeued!.id).toBe(event.id)
      expect(queue.size()).toBe(0)
    })

    it('should return null when peeking an empty queue', () => {
      expect(queue.peek()).toBeNull()

      const event = createMockOrchestratorEvent()
      queue.enqueue(event)
      queue.dequeue()

      expect(queue.peek()).toBeNull()
    })

    it('should track size accurately after mixed enqueue/dequeue operations', () => {
      expect(queue.size()).toBe(0)

      queue.enqueue(createMockOrchestratorEvent())
      expect(queue.size()).toBe(1)

      queue.enqueue(createMockOrchestratorEvent())
      expect(queue.size()).toBe(2)

      queue.dequeue()
      expect(queue.size()).toBe(1)

      queue.enqueue(createMockOrchestratorEvent())
      queue.enqueue(createMockOrchestratorEvent())
      expect(queue.size()).toBe(3)

      queue.dequeue()
      queue.dequeue()
      expect(queue.size()).toBe(1)

      queue.dequeue()
      expect(queue.size()).toBe(0)
    })

    it('should be reusable after being fully emptied', () => {
      const event1 = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(event1)
      queue.dequeue()

      expect(queue.size()).toBe(0)

      const event2 = createMockOrchestratorEvent({ priority: 2 })
      const result = queue.enqueue(event2)

      expect(result.accepted).toBe(true)
      expect(queue.size()).toBe(1)
      expect(queue.peek()!.id).toBe(event2.id)
    })

    it('should handle events with priority 0', () => {
      const zeroPri = createMockOrchestratorEvent({ priority: 0 })
      const onePri = createMockOrchestratorEvent({ priority: 1 })

      queue.enqueue(onePri)
      queue.enqueue(zeroPri)

      const first = queue.dequeue()
      expect(first!.id).toBe(zeroPri.id)
      expect(first!.priority).toBe(0)

      const second = queue.dequeue()
      expect(second!.id).toBe(onePri.id)
    })

    it('should handle events with very high priority numbers', () => {
      const highPri = createMockOrchestratorEvent({ priority: 999999 })
      const lowPri = createMockOrchestratorEvent({ priority: 1 })

      queue.enqueue(highPri)
      queue.enqueue(lowPri)

      const first = queue.dequeue()
      expect(first!.id).toBe(lowPri.id)
      expect(first!.priority).toBe(1)

      const second = queue.dequeue()
      expect(second!.id).toBe(highPri.id)
      expect(second!.priority).toBe(999999)
    })

    it('should handle events with negative priority (treated as highest priority)', () => {
      const negativePri = createMockOrchestratorEvent({ priority: -1 })
      const zeroPri = createMockOrchestratorEvent({ priority: 0 })
      const normalPri = createMockOrchestratorEvent({ priority: 3 })

      queue.enqueue(normalPri)
      queue.enqueue(zeroPri)
      queue.enqueue(negativePri)

      const first = queue.dequeue()
      expect(first!.id).toBe(negativePri.id)
      expect(first!.priority).toBe(-1)

      const second = queue.dequeue()
      expect(second!.id).toBe(zeroPri.id)

      const third = queue.dequeue()
      expect(third!.id).toBe(normalPri.id)
    })

    it('should maintain insertion order for items with same priority across many items', () => {
      const events = Array.from({ length: 50 }, () => createMockOrchestratorEvent({ priority: 5 }))

      for (const event of events) {
        queue.enqueue(event)
      }

      const dequeuedIds: string[] = []
      while (queue.size() > 0) {
        dequeuedIds.push(queue.dequeue()!.id)
      }

      const expectedIds = events.map((e) => e.id)
      expect(dequeuedIds).toEqual(expectedIds)
    })

    it('should handle rapid alternating enqueue/dequeue correctly', () => {
      const results: string[] = []

      const e1 = createMockOrchestratorEvent({ priority: 2 })
      queue.enqueue(e1)

      const e2 = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(e2)

      results.push(queue.dequeue()!.id)
      expect(results[0]).toBe(e2.id)

      const e3 = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(e3)

      results.push(queue.dequeue()!.id)
      expect(results[1]).toBe(e3.id)

      results.push(queue.dequeue()!.id)
      expect(results[2]).toBe(e1.id)

      expect(queue.dequeue()).toBeNull()
    })

    it('should handle events with empty payload', () => {
      const event = createMockOrchestratorEvent({ payload: {} })
      const result = queue.enqueue(event)

      expect(result.accepted).toBe(true)
      const dequeued = queue.dequeue()
      expect(dequeued!.payload).toEqual({})
    })

    it('should handle events with extremely long payload strings', () => {
      const longString = 'x'.repeat(100_000)
      const event = createMockOrchestratorEvent({
        payload: { description: longString },
      })

      const result = queue.enqueue(event)
      expect(result.accepted).toBe(true)

      const dequeued = queue.dequeue()
      expect((dequeued!.payload as Record<string, unknown>).description).toBe(longString)
    })

    it('should return consistent accepted and position info on enqueue', () => {
      const results = Array.from({ length: 10 }, () => {
        const event = createMockOrchestratorEvent({ priority: 3 })
        return queue.enqueue(event)
      })

      for (const result of results) {
        expect(result.accepted).toBe(true)
        expect(typeof result.position).toBe('number')
        expect(result.position).toBeGreaterThan(0)
      }
    })

    it('should return accepted false with reason for duplicate idempotency keys', () => {
      const event1 = createMockOrchestratorEvent({ idempotencyKey: 'same-key' })
      const event2 = createMockOrchestratorEvent({ idempotencyKey: 'same-key' })

      const r1 = queue.enqueue(event1)
      const r2 = queue.enqueue(event2)

      expect(r1.accepted).toBe(true)
      expect(r2.accepted).toBe(false)
      expect(r2.reason).toBeDefined()
      expect(r2.position).toBeUndefined()
    })

    it('should allow re-enqueue of an idempotency key after dequeue clears it', () => {
      const event1 = createMockOrchestratorEvent({ idempotencyKey: 'reuse-key' })
      queue.enqueue(event1)
      queue.dequeue()

      const event2 = createMockOrchestratorEvent({ idempotencyKey: 'reuse-key' })
      const result = queue.enqueue(event2)
      expect(result.accepted).toBe(true)
      expect(queue.size()).toBe(1)
    })

    it('should allow re-enqueue of an idempotency key after remove clears it', () => {
      const event1 = createMockOrchestratorEvent({ idempotencyKey: 'remove-reuse' })
      queue.enqueue(event1)
      queue.remove(event1.id)

      const event2 = createMockOrchestratorEvent({ idempotencyKey: 'remove-reuse' })
      const result = queue.enqueue(event2)
      expect(result.accepted).toBe(true)
      expect(queue.size()).toBe(1)
    })

    it('should handle enqueue during iteration (enqueue between dequeues)', () => {
      queue.enqueue(createMockOrchestratorEvent({ priority: 2 }))
      queue.enqueue(createMockOrchestratorEvent({ priority: 2 }))

      const first = queue.dequeue()
      expect(first).not.toBeNull()

      const injected = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(injected)

      const second = queue.dequeue()
      expect(second!.id).toBe(injected.id)

      const third = queue.dequeue()
      expect(third).not.toBeNull()

      expect(queue.dequeue()).toBeNull()
    })

    it('should enqueue 1000 items, dequeue all, and verify size is 0', () => {
      for (let i = 0; i < 1000; i++) {
        queue.enqueue(createMockOrchestratorEvent({ priority: (i % 10) + 1 }))
      }

      expect(queue.size()).toBe(1000)

      for (let i = 0; i < 1000; i++) {
        const item = queue.dequeue()
        expect(item).not.toBeNull()
      }

      expect(queue.size()).toBe(0)
      expect(queue.dequeue()).toBeNull()
    })

    it('should remove a middle item and maintain correct ordering', () => {
      const e1 = createMockOrchestratorEvent({ priority: 1 })
      const e2 = createMockOrchestratorEvent({ priority: 2 })
      const e3 = createMockOrchestratorEvent({ priority: 3 })
      const e4 = createMockOrchestratorEvent({ priority: 2 })

      queue.enqueue(e1)
      queue.enqueue(e2)
      queue.enqueue(e3)
      queue.enqueue(e4)

      queue.remove(e2.id)
      expect(queue.size()).toBe(3)

      expect(queue.dequeue()!.id).toBe(e1.id)
      expect(queue.dequeue()!.id).toBe(e4.id)
      expect(queue.dequeue()!.id).toBe(e3.id)
    })

    it('should return false when removing a non-existent item', () => {
      queue.enqueue(createMockOrchestratorEvent())

      expect(queue.remove('does-not-exist')).toBe(false)
      expect(queue.size()).toBe(1)
    })

    it('should return false when removing from an empty queue', () => {
      expect(queue.remove('any-id')).toBe(false)
    })

    it('should correctly order a mix of all event types with varying priorities', () => {
      const events = [
        createMockOrchestratorEvent({ type: 'NEW_TASK', priority: 5 }),
        createMockOrchestratorEvent({ type: 'REVIEW_REQUEST', priority: 1 }),
        createMockOrchestratorEvent({ type: 'RE_REVIEW', priority: 2 }),
        createMockOrchestratorEvent({ type: 'CODERABBIT_TASK', priority: 4 }),
        createMockOrchestratorEvent({ type: 'PLAN_APPROVED', priority: 3 }),
      ]

      for (const event of events) {
        queue.enqueue(event)
      }

      expect(queue.dequeue()!.type).toBe('REVIEW_REQUEST')
      expect(queue.dequeue()!.type).toBe('RE_REVIEW')
      expect(queue.dequeue()!.type).toBe('PLAN_APPROVED')
      expect(queue.dequeue()!.type).toBe('CODERABBIT_TASK')
      expect(queue.dequeue()!.type).toBe('NEW_TASK')
    })

    it('should update peek result after dequeue', () => {
      const e1 = createMockOrchestratorEvent({ priority: 1 })
      const e2 = createMockOrchestratorEvent({ priority: 2 })

      queue.enqueue(e1)
      queue.enqueue(e2)

      expect(queue.peek()!.id).toBe(e1.id)

      queue.dequeue()

      expect(queue.peek()!.id).toBe(e2.id)
    })

    it('should update peek result after higher-priority enqueue', () => {
      const low = createMockOrchestratorEvent({ priority: 5 })
      queue.enqueue(low)

      expect(queue.peek()!.id).toBe(low.id)

      const high = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(high)

      expect(queue.peek()!.id).toBe(high.id)
    })

    it('should handle position correctly when inserting at the front', () => {
      const lowPri = createMockOrchestratorEvent({ priority: 5 })
      queue.enqueue(lowPri)

      const highPri = createMockOrchestratorEvent({ priority: 1 })
      const result = queue.enqueue(highPri)

      expect(result.position).toBe(1)
    })

    it('should handle position correctly when inserting at the back', () => {
      const highPri = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(highPri)

      const lowPri = createMockOrchestratorEvent({ priority: 5 })
      const result = queue.enqueue(lowPri)

      expect(result.position).toBe(2)
    })

    it('should handle multiple priority levels with FIFO within each level', () => {
      const p1a = createMockOrchestratorEvent({ priority: 1 })
      const p1b = createMockOrchestratorEvent({ priority: 1 })
      const p3a = createMockOrchestratorEvent({ priority: 3 })
      const p3b = createMockOrchestratorEvent({ priority: 3 })
      const p2a = createMockOrchestratorEvent({ priority: 2 })
      const p2b = createMockOrchestratorEvent({ priority: 2 })

      queue.enqueue(p3a)
      queue.enqueue(p1a)
      queue.enqueue(p2a)
      queue.enqueue(p3b)
      queue.enqueue(p1b)
      queue.enqueue(p2b)

      expect(queue.dequeue()!.id).toBe(p1a.id)
      expect(queue.dequeue()!.id).toBe(p1b.id)
      expect(queue.dequeue()!.id).toBe(p2a.id)
      expect(queue.dequeue()!.id).toBe(p2b.id)
      expect(queue.dequeue()!.id).toBe(p3a.id)
      expect(queue.dequeue()!.id).toBe(p3b.id)
    })

    it('should handle events with different sources at the same priority', () => {
      const github = createMockOrchestratorEvent({ source: 'github', priority: 2 })
      const notion = createMockOrchestratorEvent({ source: 'notion', priority: 2 })
      const slack = createMockOrchestratorEvent({ source: 'slack', priority: 2 })

      queue.enqueue(github)
      queue.enqueue(notion)
      queue.enqueue(slack)

      expect(queue.dequeue()!.source).toBe('github')
      expect(queue.dequeue()!.source).toBe('notion')
      expect(queue.dequeue()!.source).toBe('slack')
    })

    it('should isolate separate PriorityQueue instances', () => {
      const queue2 = new PriorityQueue()

      const event1 = createMockOrchestratorEvent({ priority: 1 })
      const event2 = createMockOrchestratorEvent({ priority: 1 })

      queue.enqueue(event1)
      queue2.enqueue(event2)

      expect(queue.size()).toBe(1)
      expect(queue2.size()).toBe(1)

      expect(queue.dequeue()!.id).toBe(event1.id)
      expect(queue2.dequeue()!.id).toBe(event2.id)

      expect(queue.size()).toBe(0)
      expect(queue2.size()).toBe(0)
    })

    it('should not share idempotency keys across separate instances', () => {
      const queue2 = new PriorityQueue()

      const event1 = createMockOrchestratorEvent({ idempotencyKey: 'shared-key' })
      const event2 = createMockOrchestratorEvent({ idempotencyKey: 'shared-key' })

      const r1 = queue.enqueue(event1)
      const r2 = queue2.enqueue(event2)

      expect(r1.accepted).toBe(true)
      expect(r2.accepted).toBe(true)
    })

    it('should handle complex payload objects', () => {
      const event = createMockOrchestratorEvent({
        payload: {
          nested: { deeply: { value: 42 } },
          array: [1, 2, 3],
          nullField: null,
          boolField: false,
        },
      })

      queue.enqueue(event)
      const dequeued = queue.dequeue()

      expect(dequeued!.payload).toEqual({
        nested: { deeply: { value: 42 } },
        array: [1, 2, 3],
        nullField: null,
        boolField: false,
      })
    })

    it('should correctly report size as 0 after removing all items via remove()', () => {
      const e1 = createMockOrchestratorEvent()
      const e2 = createMockOrchestratorEvent()
      const e3 = createMockOrchestratorEvent()

      queue.enqueue(e1)
      queue.enqueue(e2)
      queue.enqueue(e3)

      queue.remove(e1.id)
      queue.remove(e2.id)
      queue.remove(e3.id)

      expect(queue.size()).toBe(0)
      expect(queue.peek()).toBeNull()
      expect(queue.dequeue()).toBeNull()
    })

    it('should handle alternating enqueue/dequeue with changing priorities', () => {
      const e1 = createMockOrchestratorEvent({ priority: 5 })
      queue.enqueue(e1)

      expect(queue.dequeue()!.id).toBe(e1.id)

      const e2 = createMockOrchestratorEvent({ priority: 1 })
      queue.enqueue(e2)

      const e3 = createMockOrchestratorEvent({ priority: 3 })
      queue.enqueue(e3)

      expect(queue.dequeue()!.id).toBe(e2.id)
      expect(queue.dequeue()!.id).toBe(e3.id)
      expect(queue.size()).toBe(0)
    })

    it('should process 1000 items maintaining strict priority and FIFO order', () => {
      const events: ReturnType<typeof createMockOrchestratorEvent>[] = []
      for (let i = 0; i < 1000; i++) {
        events.push(createMockOrchestratorEvent({ priority: (i % 5) + 1 }))
      }

      for (const event of events) {
        queue.enqueue(event)
      }

      const dequeued: ReturnType<typeof createMockOrchestratorEvent>[] = []
      for (let i = 0; i < 1000; i++) {
        dequeued.push(queue.dequeue()!)
      }

      // Group expected events by priority and verify FIFO within each group
      for (let pri = 1; pri <= 5; pri++) {
        const expectedOrder = events.filter((e) => e.priority === pri).map((e) => e.id)
        const actualOrder = dequeued.filter((e) => e.priority === pri).map((e) => e.id)
        expect(actualOrder).toEqual(expectedOrder)
      }

      // Verify overall priority ordering: all pri-1 before pri-2, etc.
      let lastPriority = 0
      for (const item of dequeued) {
        expect(item.priority).toBeGreaterThanOrEqual(lastPriority)
        lastPriority = item.priority
      }
    })
  })

  describe('Redis persistence', () => {
    function createMockRedis() {
      return {
        zadd: vi.fn().mockResolvedValue(1),
        zrem: vi.fn().mockResolvedValue(1),
        zrange: vi.fn().mockResolvedValue([]),
        get: vi.fn().mockResolvedValue(null),
        set: vi.fn().mockResolvedValue('OK'),
        sadd: vi.fn().mockResolvedValue(1),
        srem: vi.fn().mockResolvedValue(1),
        sismember: vi.fn().mockResolvedValue(0),
      }
    }

    describe('persistEnqueue', () => {
      it('calls zadd, set, and sadd when Redis is available', () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })
        const event = createMockOrchestratorEvent({ priority: 2 })

        q.enqueue(event)

        expect(redis.zadd).toHaveBeenCalledWith('test:queue', expect.any(Number), event.id)
        expect(redis.set).toHaveBeenCalledWith(
          `test:queue:events:${event.id}`,
          JSON.stringify(event)
        )
        expect(redis.sadd).toHaveBeenCalledWith('test:queue:idempotency', event.idempotencyKey)
      })

      it('does not throw when no Redis is configured', () => {
        const q = new PriorityQueue()
        const event = createMockOrchestratorEvent()

        expect(() => q.enqueue(event)).not.toThrow()
      })

      it('catches Redis failure silently', () => {
        const redis = createMockRedis()
        redis.zadd.mockImplementation(() => {
          throw new Error('connection refused')
        })
        const q = new PriorityQueue({ redis })
        const event = createMockOrchestratorEvent()

        expect(() => q.enqueue(event)).not.toThrow()
        expect(q.size()).toBe(1)
      })
    })

    describe('persistDequeue', () => {
      it('calls zrem and srem when Redis is available', () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })
        const event = createMockOrchestratorEvent()

        q.enqueue(event)
        q.dequeue()

        expect(redis.zrem).toHaveBeenCalledWith('test:queue', event.id)
        expect(redis.srem).toHaveBeenCalledWith('test:queue:idempotency', event.idempotencyKey)
      })

      it('does not throw when no Redis is configured', () => {
        const q = new PriorityQueue()
        const event = createMockOrchestratorEvent()

        q.enqueue(event)
        expect(() => q.dequeue()).not.toThrow()
      })

      it('catches Redis failure silently', () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis })
        const event = createMockOrchestratorEvent()

        q.enqueue(event)

        redis.zrem.mockImplementation(() => {
          throw new Error('connection refused')
        })

        expect(() => q.dequeue()).not.toThrow()
      })
    })

    describe('persistRemove', () => {
      it('calls zrem and srem when Redis is available', () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })
        const event = createMockOrchestratorEvent()

        q.enqueue(event)
        redis.zrem.mockClear()
        redis.srem.mockClear()

        q.remove(event.id)

        expect(redis.zrem).toHaveBeenCalledWith('test:queue', event.id)
        expect(redis.srem).toHaveBeenCalledWith('test:queue:idempotency', event.idempotencyKey)
      })

      it('does not throw when no Redis is configured', () => {
        const q = new PriorityQueue()
        const event = createMockOrchestratorEvent()

        q.enqueue(event)
        expect(() => q.remove(event.id)).not.toThrow()
      })

      it('catches Redis failure silently', () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis })
        const event = createMockOrchestratorEvent()

        q.enqueue(event)

        redis.zrem.mockImplementation(() => {
          throw new Error('connection refused')
        })

        expect(() => q.remove(event.id)).not.toThrow()
      })
    })

    describe('restore', () => {
      it('returns immediately when no Redis is configured', async () => {
        const q = new PriorityQueue()
        await expect(q.restore()).resolves.toBeUndefined()
        expect(q.size()).toBe(0)
      })

      it('restores events from Redis sorted set', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })

        const event1 = createMockOrchestratorEvent({ id: 'restored-1', priority: 2 })
        const event2 = createMockOrchestratorEvent({ id: 'restored-2', priority: 1 })
        const score1 = 2_000_001
        const score2 = 1_000_002

        redis.zrange.mockResolvedValue(['restored-1', String(score1), 'restored-2', String(score2)])
        redis.get.mockImplementation((key: string) => {
          if (key === 'test:queue:events:restored-1') return Promise.resolve(JSON.stringify(event1))
          if (key === 'test:queue:events:restored-2') return Promise.resolve(JSON.stringify(event2))
          return Promise.resolve(null)
        })

        await q.restore()

        expect(q.size()).toBe(2)
        // Lower score (higher priority) should come first
        const first = q.dequeue()
        expect(first!.id).toBe('restored-2')
        const second = q.dequeue()
        expect(second!.id).toBe('restored-1')
      })

      it('restores idempotency keys so duplicates are rejected', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })

        const event = createMockOrchestratorEvent({
          id: 'restored-idem',
          idempotencyKey: 'unique-key-1',
          priority: 1,
        })
        const score = 1_000_001

        redis.zrange.mockResolvedValue(['restored-idem', String(score)])
        redis.get.mockResolvedValue(JSON.stringify(event))

        await q.restore()

        const duplicate = createMockOrchestratorEvent({ idempotencyKey: 'unique-key-1' })
        const result = q.enqueue(duplicate)

        expect(result.accepted).toBe(false)
        expect(result.reason).toMatch(/duplicate/i)
      })

      it('updates sequence counter to max restored sequence', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })

        const event = createMockOrchestratorEvent({ id: 'seq-test', priority: 3 })
        const score = 3_000_050 // sequence = 50

        redis.zrange.mockResolvedValue(['seq-test', String(score)])
        redis.get.mockResolvedValue(JSON.stringify(event))

        await q.restore()

        // Enqueue a new event — its sequence should be > 50
        const newEvent = createMockOrchestratorEvent({ priority: 3 })
        q.enqueue(newEvent)

        // Dequeue both: restored event (score 3_000_050) should come first,
        // new event (score 3_000_051+) should come second
        const first = q.dequeue()
        const second = q.dequeue()
        expect(first!.id).toBe('seq-test')
        expect(second!.id).toBe(newEvent.id)
      })

      it('skips entries with missing event JSON', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })

        const event = createMockOrchestratorEvent({ id: 'exists', priority: 1 })

        redis.zrange.mockResolvedValue([
          'missing-event',
          String(1_000_001),
          'exists',
          String(1_000_002),
        ])
        redis.get.mockImplementation((key: string) => {
          if (key === 'test:queue:events:exists') return Promise.resolve(JSON.stringify(event))
          return Promise.resolve(null)
        })

        await q.restore()

        expect(q.size()).toBe(1)
        expect(q.dequeue()!.id).toBe('exists')
      })

      it('handles Redis failure gracefully and continues in-memory', async () => {
        const redis = createMockRedis()
        redis.zrange.mockRejectedValue(new Error('Redis down'))
        const q = new PriorityQueue({ redis })

        await expect(q.restore()).resolves.toBeUndefined()
        expect(q.size()).toBe(0)

        // Queue still works in-memory
        const event = createMockOrchestratorEvent()
        q.enqueue(event)
        expect(q.size()).toBe(1)
      })

      it('parses createdAt as Date from JSON', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis, key: 'test:queue' })

        const now = new Date('2025-06-15T12:00:00.000Z')
        const event = createMockOrchestratorEvent({ id: 'date-test', priority: 1 })
        event.createdAt = now

        redis.zrange.mockResolvedValue(['date-test', String(1_000_001)])
        redis.get.mockResolvedValue(JSON.stringify(event))

        await q.restore()

        const restored = q.dequeue()
        expect(restored!.createdAt).toBeInstanceOf(Date)
        expect(restored!.createdAt.toISOString()).toBe('2025-06-15T12:00:00.000Z')
      })

      it('uses default key when none provided', async () => {
        const redis = createMockRedis()
        const q = new PriorityQueue({ redis })

        redis.zrange.mockResolvedValue([])

        await q.restore()

        expect(redis.zrange).toHaveBeenCalledWith(
          'orchestrator:priority-queue',
          0,
          -1,
          'WITHSCORES'
        )
      })
    })
  })
})
