import { EventEmitter } from 'node:events'
import type { Timer, TimerType } from '../types.js'

export type TimerCallback = (timer: Timer) => void

interface InternalTimer extends Timer {
  callback: TimerCallback
  timeoutId: ReturnType<typeof setTimeout> | null
  createdAt: number
  cycleCount: number
  maxCycles: number
  retryAttempt: number
  escalationCallback?: TimerCallback
}

export interface TimerManagerOptions {
  settleMs?: number
  settleMaxMs?: number
  maintenanceMs?: number
  maxMaintenanceCycles?: number
  maxRetries?: number
  redis?: RedisClient
}

export interface RedisClient {
  zadd(key: string, ...args: (string | number)[]): Promise<number>
  zrangebyscore(
    key: string,
    min: string | number,
    max: string | number
  ): Promise<string[]>
  zrem(key: string, ...members: string[]): Promise<number>
}

const SETTLE_MS = 1_800_000 // 30 min
const SETTLE_MAX_MS = 14_400_000 // 4 hours
const MAINTENANCE_MS = 1_200_000 // 20 min
const MAX_MAINTENANCE_CYCLES = 3
const MAX_RETRIES = 3
const RETRY_BASE_MS = 60_000 // 1 min

export class TimerManager extends EventEmitter {
  private timers = new Map<string, InternalTimer>()
  private settleMs: number
  private settleMaxMs: number
  private maintenanceMs: number
  private maxMaintenanceCycles: number
  private maxRetries: number
  private redis?: RedisClient

  constructor(options: TimerManagerOptions = {}) {
    super()
    this.settleMs = options.settleMs ?? SETTLE_MS
    this.settleMaxMs = options.settleMaxMs ?? SETTLE_MAX_MS
    this.maintenanceMs = options.maintenanceMs ?? MAINTENANCE_MS
    this.maxMaintenanceCycles = options.maxMaintenanceCycles ?? MAX_MAINTENANCE_CYCLES
    this.maxRetries = options.maxRetries ?? MAX_RETRIES
    this.redis = options.redis
  }

  createTimer(
    type: TimerType,
    targetId: string,
    callback: TimerCallback,
    metadata: Record<string, unknown> = {},
    escalationCallback?: TimerCallback
  ): Timer {
    const id = `${targetId}:${type}`

    // Cancel existing timer with same id
    if (this.timers.has(id)) {
      this.cancelTimerInternal(id, false)
    }

    const now = Date.now()
    const durationMs = this.getDuration(type, 0)
    const expiresAt = new Date(now + durationMs)

    const internal: InternalTimer = {
      id,
      type,
      targetId,
      expiresAt,
      metadata,
      resetCount: 0,
      callback,
      timeoutId: null,
      createdAt: now,
      cycleCount: 0,
      maxCycles: type === 'maintenance' ? this.maxMaintenanceCycles : 1,
      retryAttempt: 0,
      escalationCallback,
    }

    this.timers.set(id, internal)
    this.scheduleTimer(internal)
    this.persistTimer(internal)

    const timer = this.toTimer(internal)
    this.emit('timer:created', timer)
    return timer
  }

  resetTimer(timerId: string): void {
    const internal = this.timers.get(timerId)
    if (!internal || internal.type !== 'settle') return

    if (internal.timeoutId !== null) {
      clearTimeout(internal.timeoutId)
    }

    internal.resetCount++
    const now = Date.now()
    const elapsed = now - internal.createdAt
    const newExpiry = now + this.settleMs

    // Cap at settleMaxMs from creation time
    if (elapsed + this.settleMs > this.settleMaxMs) {
      internal.expiresAt = new Date(internal.createdAt + this.settleMaxMs)
    } else {
      internal.expiresAt = new Date(newExpiry)
    }

    this.scheduleTimer(internal)
    this.persistTimer(internal)

    this.emit('timer:reset', this.toTimer(internal))
  }

  cancelTimer(timerId: string): void {
    this.cancelTimerInternal(timerId, true)
  }

  getTimer(timerId: string): Timer | null {
    const internal = this.timers.get(timerId)
    return internal ? this.toTimer(internal) : null
  }

  getActiveTimers(): Timer[] {
    return Array.from(this.timers.values()).map((t) => this.toTimer(t))
  }

  async recoverTimers(
    callbacks: Map<string, { callback: TimerCallback; escalationCallback?: TimerCallback }>
  ): Promise<void> {
    if (!this.redis) return

    const now = Date.now()
    // Get all timers (up to far future)
    const entries = await this.redis.zrangebyscore('timers:active', 0, '+inf')

    for (const entry of entries) {
      const data = JSON.parse(entry) as {
        id: string
        type: TimerType
        targetId: string
        expiresAt: number
        metadata: Record<string, unknown>
        resetCount: number
        createdAt: number
        cycleCount: number
        maxCycles: number
        retryAttempt: number
      }

      const handler = callbacks.get(data.id)
      if (!handler) continue

      const remainingMs = data.expiresAt - now

      const internal: InternalTimer = {
        id: data.id,
        type: data.type,
        targetId: data.targetId,
        expiresAt: new Date(data.expiresAt),
        metadata: data.metadata,
        resetCount: data.resetCount,
        callback: handler.callback,
        timeoutId: null,
        createdAt: data.createdAt,
        cycleCount: data.cycleCount,
        maxCycles: data.maxCycles,
        retryAttempt: data.retryAttempt,
        escalationCallback: handler.escalationCallback,
      }

      this.timers.set(data.id, internal)

      if (remainingMs <= 0) {
        // Fire immediately for expired timers
        this.fireTimer(internal)
      } else {
        this.scheduleTimer(internal)
      }
    }
  }

  private cancelTimerInternal(timerId: string, emitEvent: boolean): void {
    const internal = this.timers.get(timerId)
    if (!internal) return

    if (internal.timeoutId !== null) {
      clearTimeout(internal.timeoutId)
    }

    const timer = this.toTimer(internal)
    this.timers.delete(timerId)
    this.removeFromRedis(timerId)

    if (emitEvent) {
      this.emit('timer:cancelled', timer)
    }
  }

  private scheduleTimer(internal: InternalTimer): void {
    const remainingMs = internal.expiresAt.getTime() - Date.now()
    const delay = Math.max(0, remainingMs)

    internal.timeoutId = setTimeout(() => {
      this.fireTimer(internal)
    }, delay)
  }

  private fireTimer(internal: InternalTimer): void {
    internal.cycleCount++

    if (internal.type === 'maintenance') {
      if (internal.cycleCount <= internal.maxCycles) {
        internal.callback(this.toTimer(internal))
        this.emit('timer:expired', this.toTimer(internal))

        if (internal.cycleCount < internal.maxCycles) {
          // Schedule next cycle
          internal.expiresAt = new Date(Date.now() + this.maintenanceMs)
          this.scheduleTimer(internal)
          this.persistTimer(internal)
        } else {
          // Max cycles reached — fire escalation
          if (internal.escalationCallback) {
            internal.escalationCallback(this.toTimer(internal))
          }
          this.timers.delete(internal.id)
          this.removeFromRedis(internal.id)
        }
      }
    } else if (internal.type === 'retry') {
      internal.retryAttempt++
      const timerSnapshot = this.toTimer(internal)
      timerSnapshot.metadata = {
        ...timerSnapshot.metadata,
        retryCount: internal.retryAttempt,
      }
      internal.callback(timerSnapshot)
      this.emit('timer:expired', timerSnapshot)

      if (internal.retryAttempt < this.maxRetries) {
        // Schedule next retry with exponential backoff
        const nextDelay = this.getDuration('retry', internal.retryAttempt)
        internal.expiresAt = new Date(Date.now() + nextDelay)
        this.scheduleTimer(internal)
        this.persistTimer(internal)
      } else {
        // Escalate
        if (internal.escalationCallback) {
          internal.escalationCallback(timerSnapshot)
        }
        this.timers.delete(internal.id)
        this.removeFromRedis(internal.id)
      }
    } else {
      // settle
      internal.callback(this.toTimer(internal))
      this.emit('timer:expired', this.toTimer(internal))
      this.timers.delete(internal.id)
      this.removeFromRedis(internal.id)
    }
  }

  private getDuration(type: TimerType, attempt: number): number {
    switch (type) {
      case 'settle':
        return this.settleMs
      case 'maintenance':
        return this.maintenanceMs
      case 'retry':
        return RETRY_BASE_MS * Math.pow(2, attempt)
    }
  }

  private toTimer(internal: InternalTimer): Timer {
    return {
      id: internal.id,
      type: internal.type,
      targetId: internal.targetId,
      expiresAt: internal.expiresAt,
      metadata: { ...internal.metadata },
      resetCount: internal.resetCount,
    }
  }

  private async persistTimer(internal: InternalTimer): Promise<void> {
    if (!this.redis) return

    const data = JSON.stringify({
      id: internal.id,
      type: internal.type,
      targetId: internal.targetId,
      expiresAt: internal.expiresAt.getTime(),
      metadata: internal.metadata,
      resetCount: internal.resetCount,
      createdAt: internal.createdAt,
      cycleCount: internal.cycleCount,
      maxCycles: internal.maxCycles,
      retryAttempt: internal.retryAttempt,
    })

    await this.redis.zadd('timers:active', internal.expiresAt.getTime(), data)
  }

  private async removeFromRedis(timerId: string): Promise<void> {
    if (!this.redis) return

    // Need to find and remove the entry by scanning
    const entries = await this.redis.zrangebyscore('timers:active', 0, '+inf')
    for (const entry of entries) {
      const data = JSON.parse(entry) as { id: string }
      if (data.id === timerId) {
        await this.redis.zrem('timers:active', entry)
        break
      }
    }
  }
}
