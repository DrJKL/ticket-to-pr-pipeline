import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockOrchestratorEvent } from '@pipeline/shared'
import { EventRouter } from './event-router.js'
import type { RawEvent, RawGitHubEvent, RawNotionEvent, RawSlackEvent } from './event-router.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

describe('EventRouter', () => {
  let router: EventRouter

  beforeEach(() => {
    router = new EventRouter()
  })

  describe('classifyEvent', () => {
    it('PR assigned as reviewer → REVIEW_REQUEST workflow', () => {
      const raw: RawGitHubEvent = {
        source: 'github',
        action: 'pr_assigned',
        data: { number: 42 },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('REVIEW_REQUEST')
      expect(event!.source).toBe('github')
      expect(event!.priority).toBe(1)
    })

    it('PR re-assigned after author changes → RE_REVIEW workflow', () => {
      const raw: RawGitHubEvent = {
        source: 'github',
        action: 'pr_reassigned',
        data: { number: 42 },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('RE_REVIEW')
      expect(event!.priority).toBe(1)
    })

    it('GitHub issue assigned → NEW_TASK workflow', () => {
      const raw: RawGitHubEvent = {
        source: 'github',
        action: 'issue_assigned',
        data: { number: 10 },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('NEW_TASK')
      expect(event!.source).toBe('github')
    })

    it('CodeRabbit issue assigned → CODERABBIT_TASK workflow', () => {
      const raw: RawGitHubEvent = {
        source: 'github',
        action: 'issue_assigned',
        data: { number: 11, labels: [{ name: 'coderabbit' }] },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('CODERABBIT_TASK')
      expect(event!.priority).toBe(3)
    })

    it('Notion task assigned → NEW_TASK workflow', () => {
      const raw: RawNotionEvent = {
        source: 'notion',
        action: 'task_assigned',
        data: { id: 'notion-123' },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('NEW_TASK')
      expect(event!.source).toBe('notion')
    })

    it('Slack plan approval → PLAN_APPROVED callback', () => {
      const raw: RawSlackEvent = {
        source: 'slack',
        action: 'plan_approved',
        data: { ticketId: 'ticket-1' },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('PLAN_APPROVED')
      expect(event!.source).toBe('slack')
    })

    it('Slack plan rejection → PLAN_REJECTED callback', () => {
      const raw: RawSlackEvent = {
        source: 'slack',
        action: 'plan_rejected',
        data: { ticketId: 'ticket-1' },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('PLAN_REJECTED')
    })

    it('Slack review comment selection → REVIEW_COMMENTS_SELECTED callback', () => {
      const raw: RawSlackEvent = {
        source: 'slack',
        action: 'review_comments_selected',
        data: { prUrl: 'https://github.com/owner/repo/pull/1' },
      }
      const event = router.classifyEvent(raw)
      expect(event).not.toBeNull()
      expect(event!.type).toBe('REVIEW_COMMENTS_SELECTED')
    })

    it('unknown event type → logs warning, drops event', () => {
      const raw = {
        source: 'github',
        action: 'unknown_action',
        data: {},
      } as unknown as RawEvent
      const event = router.classifyEvent(raw)
      expect(event).toBeNull()
    })
  })

  describe('deduplication', () => {
    it('rejects duplicate events (same idempotency key)', () => {
      const key = router.generateIdempotencyKey('NEW_TASK', 'issue-1')
      router.markSeen(key)
      expect(router.isDuplicate(key)).toBe(true)
    })

    it('generates idempotency key from event type + source ID', () => {
      const key = router.generateIdempotencyKey('REVIEW_REQUEST', 'pr-42')
      expect(key).toBe('REVIEW_REQUEST:pr-42')
    })

    it('idempotency window is configurable (default 1 hour)', () => {
      const shortRouter = new EventRouter({ idempotencyWindowMs: 100 })
      const key = shortRouter.generateIdempotencyKey('NEW_TASK', 'issue-5')

      // Manually set a timestamp in the past
      ;(shortRouter as unknown as { seen: Map<string, number> }).seen.set(key, Date.now() - 200)
      expect(shortRouter.isDuplicate(key)).toBe(false)
    })
  })

  describe('routing', () => {
    it('REVIEW_REQUEST → priority queue at priority 1', () => {
      const event = createMockOrchestratorEvent({ type: 'REVIEW_REQUEST', priority: 1 })
      const result = router.routeEvent(event)
      expect(result.destination).toBe('queue')
      expect(result.priority).toBe(1)
    })

    it('RE_REVIEW → priority queue at priority 1', () => {
      const event = createMockOrchestratorEvent({ type: 'RE_REVIEW', priority: 1 })
      const result = router.routeEvent(event)
      expect(result.destination).toBe('queue')
      expect(result.priority).toBe(1)
    })

    it('CODERABBIT_TASK → priority queue at priority 3', () => {
      const event = createMockOrchestratorEvent({ type: 'CODERABBIT_TASK', priority: 3 })
      const result = router.routeEvent(event)
      expect(result.destination).toBe('queue')
      expect(result.priority).toBe(3)
    })

    it('NEW_TASK (Notion) → priority queue at priority 3', () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        source: 'notion',
        priority: 3,
      })
      const result = router.routeEvent(event)
      expect(result.destination).toBe('queue')
      expect(result.priority).toBe(3)
    })

    it('NEW_TASK (GitHub) → priority queue at priority 3', () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        source: 'github',
        priority: 3,
      })
      const result = router.routeEvent(event)
      expect(result.destination).toBe('queue')
      expect(result.priority).toBe(3)
    })

    it('callbacks → direct to state machine (bypass queue)', () => {
      for (const type of [
        'PLAN_APPROVED',
        'PLAN_REJECTED',
        'REVIEW_COMMENTS_SELECTED',
        'ESCALATION_RESPONSE',
      ] as const) {
        const event = createMockOrchestratorEvent({ type })
        const result = router.routeEvent(event)
        expect(result.destination).toBe('direct')
        expect(result.priority).toBeUndefined()
      }
    })
  })
})
