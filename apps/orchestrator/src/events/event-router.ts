import { createLogger } from '@pipeline/logger'
import type { EventType, EventSource, OrchestratorEvent } from '../types.js'

const logger = createLogger({ service: 'event-router' })

export interface RawGitHubEvent {
  source: 'github'
  action: 'pr_assigned' | 'pr_reassigned' | 'issue_assigned'
  data: Record<string, unknown>
}

export interface RawNotionEvent {
  source: 'notion'
  action: 'task_assigned'
  data: Record<string, unknown>
}

export interface RawSlackEvent {
  source: 'slack'
  action: 'plan_approved' | 'plan_rejected' | 'review_comments_selected' | 'escalation_response'
  data: Record<string, unknown>
}

export type RawEvent = RawGitHubEvent | RawNotionEvent | RawSlackEvent

export interface RouteResult {
  destination: 'queue' | 'direct'
  priority?: number
}

const ACTION_TO_EVENT_TYPE: Record<string, EventType> = {
  pr_assigned: 'REVIEW_REQUEST',
  pr_reassigned: 'RE_REVIEW',
  issue_assigned: 'NEW_TASK',
  task_assigned: 'NEW_TASK',
  plan_approved: 'PLAN_APPROVED',
  plan_rejected: 'PLAN_REJECTED',
  review_comments_selected: 'REVIEW_COMMENTS_SELECTED',
  escalation_response: 'ESCALATION_RESPONSE',
}

const EVENT_TYPE_PRIORITY: Record<EventType, number> = {
  REVIEW_REQUEST: 1,
  RE_REVIEW: 1,
  NEW_TASK: 3,
  CODERABBIT_TASK: 3,
  PLAN_APPROVED: 1,
  PLAN_REJECTED: 1,
  REVIEW_COMMENTS_SELECTED: 1,
  ESCALATION_RESPONSE: 1,
}

const CALLBACK_TYPES: Set<EventType> = new Set([
  'PLAN_APPROVED',
  'PLAN_REJECTED',
  'REVIEW_COMMENTS_SELECTED',
  'ESCALATION_RESPONSE',
])

const DEFAULT_IDEMPOTENCY_WINDOW_MS = 60 * 60 * 1000 // 1 hour

function isCodeRabbitIssue(raw: RawEvent): boolean {
  if (raw.source !== 'github' || raw.action !== 'issue_assigned') return false
  const labels = raw.data.labels as { name: string }[] | undefined
  return labels?.some((l) => l.name === 'coderabbit') ?? false
}

let idCounter = 0

export class EventRouter {
  private seen = new Map<string, number>()
  private idempotencyWindowMs: number

  constructor(options?: { idempotencyWindowMs?: number }) {
    this.idempotencyWindowMs = options?.idempotencyWindowMs ?? DEFAULT_IDEMPOTENCY_WINDOW_MS
  }

  classifyEvent(raw: RawEvent): OrchestratorEvent | null {
    const eventType = this.resolveEventType(raw)
    if (!eventType) {
      logger.warn({ source: raw.source, action: raw.action }, 'Unknown event, dropping')
      return null
    }

    const source: EventSource = raw.source
    const priority = EVENT_TYPE_PRIORITY[eventType]
    const idempotencyKey = this.generateIdempotencyKey(eventType, this.extractSourceId(raw))

    idCounter++
    return {
      id: `evt-${idCounter}`,
      type: eventType,
      source,
      payload: raw.data,
      priority,
      idempotencyKey,
      createdAt: new Date(),
    }
  }

  routeEvent(event: OrchestratorEvent): RouteResult {
    if (CALLBACK_TYPES.has(event.type)) {
      return { destination: 'direct' }
    }
    return { destination: 'queue', priority: event.priority }
  }

  isDuplicate(idempotencyKey: string): boolean {
    const timestamp = this.seen.get(idempotencyKey)
    if (timestamp === undefined) return false
    if (Date.now() - timestamp > this.idempotencyWindowMs) {
      this.seen.delete(idempotencyKey)
      return false
    }
    return true
  }

  markSeen(idempotencyKey: string): void {
    this.seen.set(idempotencyKey, Date.now())
  }

  generateIdempotencyKey(eventType: string, sourceId: string): string {
    return `${eventType}:${sourceId}`
  }

  private resolveEventType(raw: RawEvent): EventType | null {
    if (isCodeRabbitIssue(raw)) return 'CODERABBIT_TASK'
    return ACTION_TO_EVENT_TYPE[raw.action] ?? null
  }

  private extractSourceId(raw: RawEvent): string {
    const id =
      (raw.data.id as string | number | undefined) ??
      (raw.data.number as string | number | undefined) ??
      (raw.data.ticketId as string | undefined) ??
      (raw.data.prUrl as string | undefined)
    return String(id ?? `${raw.source}-${raw.action}-${Date.now()}`)
  }
}
