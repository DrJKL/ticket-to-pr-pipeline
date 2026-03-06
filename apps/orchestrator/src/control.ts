import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'orchestrator-control' })

export type WorkflowType = 'all' | 'reviews' | 'tickets'

export interface PauseState {
  all: boolean
  reviews: boolean
  tickets: boolean
}

export interface ControlAuditEntry {
  action: 'pause' | 'resume'
  workflow: WorkflowType
  actor: string
  timestamp: Date
  reason?: string
}

export interface RedisLike {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<string | null>
  hgetall(key: string): Promise<Record<string, string>>
  hset(key: string, field: string, value: string): Promise<number>
}

const PAUSE_KEY = 'orchestrator:pause_state'

export class OrchestratorControl {
  private redis: RedisLike | null
  private localState: PauseState = { all: false, reviews: false, tickets: false }
  private auditLog: ControlAuditEntry[] = []

  constructor(redis: RedisLike | null = null) {
    this.redis = redis
  }

  async pause(
    workflow: WorkflowType,
    actor: string = 'system',
    reason?: string
  ): Promise<PauseState> {
    if (this.redis) {
      await this.redis.hset(PAUSE_KEY, workflow, 'true')
    }
    this.localState[workflow] = true

    if (workflow === 'all') {
      this.localState.reviews = true
      this.localState.tickets = true
      if (this.redis) {
        await this.redis.hset(PAUSE_KEY, 'reviews', 'true')
        await this.redis.hset(PAUSE_KEY, 'tickets', 'true')
      }
    }

    const entry: ControlAuditEntry = {
      action: 'pause',
      workflow,
      actor,
      timestamp: new Date(),
      reason,
    }
    this.auditLog.push(entry)
    logger.info({ workflow, actor, reason }, 'Workflow paused')

    return this.getState()
  }

  async resume(
    workflow: WorkflowType,
    actor: string = 'system',
    reason?: string
  ): Promise<PauseState> {
    if (this.redis) {
      await this.redis.hset(PAUSE_KEY, workflow, 'false')
    }
    this.localState[workflow] = false

    if (workflow === 'all') {
      this.localState.reviews = false
      this.localState.tickets = false
      if (this.redis) {
        await this.redis.hset(PAUSE_KEY, 'reviews', 'false')
        await this.redis.hset(PAUSE_KEY, 'tickets', 'false')
      }
    }

    const entry: ControlAuditEntry = {
      action: 'resume',
      workflow,
      actor,
      timestamp: new Date(),
      reason,
    }
    this.auditLog.push(entry)
    logger.info({ workflow, actor, reason }, 'Workflow resumed')

    return this.getState()
  }

  async isPaused(workflow: WorkflowType): Promise<boolean> {
    const state = await this.getState()
    if (state.all) return true
    if (workflow === 'all') return state.all
    return state[workflow]
  }

  async getState(): Promise<PauseState> {
    if (this.redis) {
      const raw = await this.redis.hgetall(PAUSE_KEY)
      return {
        all: raw.all === 'true',
        reviews: raw.reviews === 'true',
        tickets: raw.tickets === 'true',
      }
    }
    return { ...this.localState }
  }

  getAuditLog(): ControlAuditEntry[] {
    return [...this.auditLog]
  }
}
