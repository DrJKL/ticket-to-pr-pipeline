import type { OrchestratorEvent } from '../types.js'

export interface EnqueueResult {
  accepted: boolean
  position?: number
  reason?: string
}

interface QueueEntry {
  score: number
  event: OrchestratorEvent
}

interface PriorityQueueOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  redis?: any
  key?: string
}

export class PriorityQueue {
  private entries: QueueEntry[] = []
  private idempotencyKeys = new Set<string>()
  private sequence = 0
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private redis?: any
  private key: string

  constructor(options?: PriorityQueueOptions) {
    this.redis = options?.redis
    this.key = options?.key ?? 'orchestrator:priority-queue'
  }

  enqueue(event: OrchestratorEvent): EnqueueResult {
    if (this.idempotencyKeys.has(event.idempotencyKey)) {
      return { accepted: false, reason: 'Duplicate idempotency key' }
    }

    this.sequence++
    const score = event.priority * 1_000_000 + this.sequence

    const entry: QueueEntry = { score, event }
    this.insertSorted(entry)
    this.idempotencyKeys.add(event.idempotencyKey)

    this.persistEnqueue(event, score)

    const position = this.entries.indexOf(entry) + 1
    return { accepted: true, position }
  }

  dequeue(): OrchestratorEvent | null {
    if (this.entries.length === 0) {
      return null
    }

    const entry = this.entries.shift()!
    this.idempotencyKeys.delete(entry.event.idempotencyKey)

    this.persistDequeue(entry.event)

    return entry.event
  }

  peek(): OrchestratorEvent | null {
    if (this.entries.length === 0) {
      return null
    }
    return this.entries[0].event
  }

  size(): number {
    return this.entries.length
  }

  remove(eventId: string): boolean {
    const index = this.entries.findIndex((e) => e.event.id === eventId)
    if (index === -1) {
      return false
    }

    const entry = this.entries[index]
    this.entries.splice(index, 1)
    this.idempotencyKeys.delete(entry.event.idempotencyKey)

    this.persistRemove(entry.event)

    return true
  }

  async restore(): Promise<void> {
    if (!this.redis) return

    try {
      const members = await this.redis.zrange(this.key, 0, -1, 'WITHSCORES')
      for (let i = 0; i < members.length; i += 2) {
        const eventId = members[i]
        const score = Number(members[i + 1])

        const eventJson = await this.redis.get(`${this.key}:events:${eventId}`)
        if (eventJson) {
          const event = JSON.parse(eventJson) as OrchestratorEvent
          event.createdAt = new Date(event.createdAt)
          this.insertSorted({ score, event })
          this.idempotencyKeys.add(event.idempotencyKey)

          const seq = score % 1_000_000
          if (seq > this.sequence) {
            this.sequence = seq
          }
        }
      }
    } catch {
      // Redis unavailable — keep operating in-memory
    }
  }

  private insertSorted(entry: QueueEntry): void {
    let lo = 0
    let hi = this.entries.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.entries[mid].score < entry.score) {
        lo = mid + 1
      } else {
        hi = mid
      }
    }
    this.entries.splice(lo, 0, entry)
  }

  private persistEnqueue(event: OrchestratorEvent, score: number): void {
    if (!this.redis) return

    try {
      void this.redis.zadd(this.key, score, event.id)
      void this.redis.set(`${this.key}:events:${event.id}`, JSON.stringify(event))
      void this.redis.sadd(`${this.key}:idempotency`, event.idempotencyKey)
    } catch {
      // Redis unavailable — continue in-memory
    }
  }

  private persistDequeue(event: OrchestratorEvent): void {
    if (!this.redis) return

    try {
      void this.redis.zrem(this.key, event.id)
      void this.redis.srem(`${this.key}:idempotency`, event.idempotencyKey)
    } catch {
      // Redis unavailable — continue in-memory
    }
  }

  private persistRemove(event: OrchestratorEvent): void {
    if (!this.redis) return

    try {
      void this.redis.zrem(this.key, event.id)
      void this.redis.srem(`${this.key}:idempotency`, event.idempotencyKey)
    } catch {
      // Redis unavailable — continue in-memory
    }
  }
}
