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

  describe('edge cases and boundary conditions', () => {
    describe('classifyEvent with malformed inputs', () => {
      it('returns null for event with unknown action', () => {
        const raw = {
          source: 'github',
          action: 'star_added',
          data: {},
        } as unknown as RawEvent
        expect(router.classifyEvent(raw)).toBeNull()
      })

      it('returns null for event with empty string action', () => {
        const raw = {
          source: 'github',
          action: '',
          data: {},
        } as unknown as RawEvent
        expect(router.classifyEvent(raw)).toBeNull()
      })

      it('classifies event with empty payload data', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: {},
        }
        const event = router.classifyEvent(raw)
        expect(event).not.toBeNull()
        expect(event!.type).toBe('REVIEW_REQUEST')
        expect(event!.payload).toEqual({})
      })

      it('classifies event with unknown source but valid action', () => {
        const raw = {
          source: 'jira',
          action: 'pr_assigned',
          data: { id: '1' },
        } as unknown as RawEvent
        const event = router.classifyEvent(raw)
        expect(event).not.toBeNull()
        expect(event!.type).toBe('REVIEW_REQUEST')
        expect(event!.source).toBe('jira')
      })

      it('preserves original payload data through classification', () => {
        const complexPayload = {
          number: 42,
          title: 'Fix bug',
          nested: { key: 'value', arr: [1, 2, 3] },
          emoji: '🎉',
        }
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: complexPayload,
        }
        const event = router.classifyEvent(raw)
        expect(event!.payload).toBe(raw.data)
        expect(event!.payload).toEqual(complexPayload)
      })

      it('generates unique event IDs for sequential classifications', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { number: 1 },
        }
        const event1 = router.classifyEvent(raw)
        const event2 = router.classifyEvent(raw)
        expect(event1!.id).not.toBe(event2!.id)
      })

      it('sets createdAt to a Date instance', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { number: 1 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.createdAt).toBeInstanceOf(Date)
      })
    })

    describe('classifyEvent GitHub PR variations', () => {
      it('pr_assigned extracts source ID from data.number', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { number: 99 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('REVIEW_REQUEST:99')
      })

      it('pr_reassigned extracts source ID from data.number', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_reassigned',
          data: { number: 55 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('RE_REVIEW:55')
      })

      it('issue_assigned without coderabbit label → NEW_TASK', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 20, labels: [{ name: 'bug' }, { name: 'enhancement' }] },
        }
        const event = router.classifyEvent(raw)
        expect(event!.type).toBe('NEW_TASK')
      })

      it('issue_assigned with coderabbit among multiple labels → CODERABBIT_TASK', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 21, labels: [{ name: 'bug' }, { name: 'coderabbit' }, { name: 'p1' }] },
        }
        const event = router.classifyEvent(raw)
        expect(event!.type).toBe('CODERABBIT_TASK')
      })

      it('issue_assigned with empty labels array → NEW_TASK', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 22, labels: [] },
        }
        const event = router.classifyEvent(raw)
        expect(event!.type).toBe('NEW_TASK')
      })

      it('issue_assigned with no labels property → NEW_TASK', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 23 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.type).toBe('NEW_TASK')
      })
    })

    describe('classifyEvent Notion events', () => {
      it('task_assigned extracts source ID from data.id', () => {
        const raw: RawNotionEvent = {
          source: 'notion',
          action: 'task_assigned',
          data: { id: 'page-abc-123' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('NEW_TASK:page-abc-123')
        expect(event!.source).toBe('notion')
      })

      it('task_assigned with numeric id converts to string key', () => {
        const raw: RawNotionEvent = {
          source: 'notion',
          action: 'task_assigned',
          data: { id: 999 as unknown as string },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('NEW_TASK:999')
      })
    })

    describe('classifyEvent Slack interaction events', () => {
      it('escalation_response → ESCALATION_RESPONSE with priority 1', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'escalation_response',
          data: { ticketId: 'ticket-99', response: 'approved' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.type).toBe('ESCALATION_RESPONSE')
        expect(event!.priority).toBe(1)
        expect(event!.source).toBe('slack')
      })

      it('review_comments_selected extracts source ID from data.prUrl', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'review_comments_selected',
          data: { prUrl: 'https://github.com/org/repo/pull/42' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe(
          'REVIEW_COMMENTS_SELECTED:https://github.com/org/repo/pull/42'
        )
      })

      it('plan_approved extracts source ID from data.ticketId', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'plan_approved',
          data: { ticketId: 'TKT-100' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('PLAN_APPROVED:TKT-100')
      })
    })

    describe('routeEvent for every event type', () => {
      it('REVIEW_REQUEST routes to queue', () => {
        const event = createMockOrchestratorEvent({ type: 'REVIEW_REQUEST', priority: 1 })
        expect(router.routeEvent(event)).toEqual({ destination: 'queue', priority: 1 })
      })

      it('RE_REVIEW routes to queue', () => {
        const event = createMockOrchestratorEvent({ type: 'RE_REVIEW', priority: 1 })
        expect(router.routeEvent(event)).toEqual({ destination: 'queue', priority: 1 })
      })

      it('NEW_TASK routes to queue', () => {
        const event = createMockOrchestratorEvent({ type: 'NEW_TASK', priority: 3 })
        expect(router.routeEvent(event)).toEqual({ destination: 'queue', priority: 3 })
      })

      it('CODERABBIT_TASK routes to queue', () => {
        const event = createMockOrchestratorEvent({ type: 'CODERABBIT_TASK', priority: 3 })
        expect(router.routeEvent(event)).toEqual({ destination: 'queue', priority: 3 })
      })

      it('PLAN_APPROVED routes direct (high priority callback)', () => {
        const event = createMockOrchestratorEvent({ type: 'PLAN_APPROVED' })
        expect(router.routeEvent(event)).toEqual({ destination: 'direct' })
      })

      it('PLAN_REJECTED routes direct (high priority callback)', () => {
        const event = createMockOrchestratorEvent({ type: 'PLAN_REJECTED' })
        expect(router.routeEvent(event)).toEqual({ destination: 'direct' })
      })

      it('REVIEW_COMMENTS_SELECTED routes direct (high priority callback)', () => {
        const event = createMockOrchestratorEvent({ type: 'REVIEW_COMMENTS_SELECTED' })
        expect(router.routeEvent(event)).toEqual({ destination: 'direct' })
      })

      it('ESCALATION_RESPONSE routes direct (high priority callback)', () => {
        const event = createMockOrchestratorEvent({ type: 'ESCALATION_RESPONSE' })
        expect(router.routeEvent(event)).toEqual({ destination: 'direct' })
      })
    })

    describe('isDuplicate boundary conditions', () => {
      it('returns false for empty string key that was never seen', () => {
        expect(router.isDuplicate('')).toBe(false)
      })

      it('returns true for empty string key after markSeen', () => {
        router.markSeen('')
        expect(router.isDuplicate('')).toBe(true)
      })

      it('returns false for very long key that was never seen', () => {
        const longKey = 'x'.repeat(10000)
        expect(router.isDuplicate(longKey)).toBe(false)
      })

      it('returns true for very long key after markSeen', () => {
        const longKey = 'REVIEW_REQUEST:' + 'a'.repeat(10000)
        router.markSeen(longKey)
        expect(router.isDuplicate(longKey)).toBe(true)
      })

      it('distinguishes similar but different keys', () => {
        router.markSeen('NEW_TASK:issue-1')
        expect(router.isDuplicate('NEW_TASK:issue-1')).toBe(true)
        expect(router.isDuplicate('NEW_TASK:issue-10')).toBe(false)
        expect(router.isDuplicate('NEW_TASK:issue-')).toBe(false)
        expect(router.isDuplicate('REVIEW_REQUEST:issue-1')).toBe(false)
      })

      it('expires entries after idempotency window', () => {
        const shortRouter = new EventRouter({ idempotencyWindowMs: 50 })
        const key = 'NEW_TASK:issue-expire'
        ;(shortRouter as unknown as { seen: Map<string, number> }).seen.set(key, Date.now() - 100)
        expect(shortRouter.isDuplicate(key)).toBe(false)
      })

      it('does not expire entries within idempotency window', () => {
        const shortRouter = new EventRouter({ idempotencyWindowMs: 5000 })
        const key = 'NEW_TASK:issue-fresh'
        shortRouter.markSeen(key)
        expect(shortRouter.isDuplicate(key)).toBe(true)
      })

      it('cleans up expired entry from seen map', () => {
        const shortRouter = new EventRouter({ idempotencyWindowMs: 50 })
        const key = 'NEW_TASK:issue-cleanup'
        const seenMap = (shortRouter as unknown as { seen: Map<string, number> }).seen
        seenMap.set(key, Date.now() - 100)
        shortRouter.isDuplicate(key)
        expect(seenMap.has(key)).toBe(false)
      })
    })

    describe('markSeen behavior', () => {
      it('markSeen same key twice is idempotent (still duplicate)', () => {
        const key = 'REVIEW_REQUEST:pr-1'
        router.markSeen(key)
        router.markSeen(key)
        expect(router.isDuplicate(key)).toBe(true)
      })

      it('markSeen updates timestamp on re-mark', () => {
        const key = 'RE_REVIEW:pr-2'
        const seenMap = (router as unknown as { seen: Map<string, number> }).seen
        seenMap.set(key, Date.now() - 999999)
        router.markSeen(key)
        const newTimestamp = seenMap.get(key)!
        expect(Date.now() - newTimestamp).toBeLessThan(1000)
      })

      it('markSeen multiple different keys tracks all independently', () => {
        router.markSeen('NEW_TASK:1')
        router.markSeen('NEW_TASK:2')
        router.markSeen('REVIEW_REQUEST:3')
        expect(router.isDuplicate('NEW_TASK:1')).toBe(true)
        expect(router.isDuplicate('NEW_TASK:2')).toBe(true)
        expect(router.isDuplicate('REVIEW_REQUEST:3')).toBe(true)
        expect(router.isDuplicate('NEW_TASK:4')).toBe(false)
      })
    })

    describe('generateIdempotencyKey', () => {
      it('produces deterministic output for same inputs', () => {
        const key1 = router.generateIdempotencyKey('REVIEW_REQUEST', 'pr-42')
        const key2 = router.generateIdempotencyKey('REVIEW_REQUEST', 'pr-42')
        expect(key1).toBe(key2)
      })

      it('produces different keys for different event types', () => {
        const key1 = router.generateIdempotencyKey('REVIEW_REQUEST', 'pr-42')
        const key2 = router.generateIdempotencyKey('RE_REVIEW', 'pr-42')
        expect(key1).not.toBe(key2)
      })

      it('produces different keys for different source IDs', () => {
        const key1 = router.generateIdempotencyKey('NEW_TASK', 'issue-1')
        const key2 = router.generateIdempotencyKey('NEW_TASK', 'issue-2')
        expect(key1).not.toBe(key2)
      })

      it('contains source information (event type prefix)', () => {
        const key = router.generateIdempotencyKey('CODERABBIT_TASK', 'issue-5')
        expect(key).toContain('CODERABBIT_TASK')
        expect(key).toContain('issue-5')
      })

      it('handles special characters in source ID', () => {
        const key = router.generateIdempotencyKey(
          'REVIEW_COMMENTS_SELECTED',
          'https://github.com/org/repo/pull/1?tab=files#diff-abc'
        )
        expect(key).toBe(
          'REVIEW_COMMENTS_SELECTED:https://github.com/org/repo/pull/1?tab=files#diff-abc'
        )
      })

      it('handles empty string source ID', () => {
        const key = router.generateIdempotencyKey('NEW_TASK', '')
        expect(key).toBe('NEW_TASK:')
      })

      it('handles unicode in source ID', () => {
        const key = router.generateIdempotencyKey('NEW_TASK', 'ticket-🎉-日本語')
        expect(key).toBe('NEW_TASK:ticket-🎉-日本語')
      })
    })

    describe('source ID extraction from raw events', () => {
      it('falls back to data.number when data.id is missing', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { number: 77 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toContain('77')
      })

      it('prefers data.id over data.number', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { id: 'explicit-id', number: 77 },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('REVIEW_REQUEST:explicit-id')
      })

      it('falls back to data.ticketId when id and number are missing', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'plan_approved',
          data: { ticketId: 'TKT-5' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe('PLAN_APPROVED:TKT-5')
      })

      it('falls back to data.prUrl when id, number, ticketId are missing', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'review_comments_selected',
          data: { prUrl: 'https://github.com/org/repo/pull/99' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toBe(
          'REVIEW_COMMENTS_SELECTED:https://github.com/org/repo/pull/99'
        )
      })

      it('generates fallback source ID when no known fields exist', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { someOtherField: 'value' },
        }
        const event = router.classifyEvent(raw)
        expect(event!.idempotencyKey).toMatch(/^REVIEW_REQUEST:github-pr_assigned-\d+$/)
      })
    })

    describe('end-to-end classify → route flows', () => {
      it('GitHub PR assigned classifies and routes to queue', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'pr_assigned',
          data: { number: 42 },
        }
        const event = router.classifyEvent(raw)!
        const route = router.routeEvent(event)
        expect(route.destination).toBe('queue')
        expect(route.priority).toBe(1)
      })

      it('Slack plan_approved classifies and routes direct', () => {
        const raw: RawSlackEvent = {
          source: 'slack',
          action: 'plan_approved',
          data: { ticketId: 'TKT-1' },
        }
        const event = router.classifyEvent(raw)!
        const route = router.routeEvent(event)
        expect(route.destination).toBe('direct')
        expect(route.priority).toBeUndefined()
      })

      it('GitHub NEW_TASK classifies and routes to queue at priority 3', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 10 },
        }
        const event = router.classifyEvent(raw)!
        const route = router.routeEvent(event)
        expect(route.destination).toBe('queue')
        expect(route.priority).toBe(3)
      })

      it('CODERABBIT_TASK classifies and routes to queue at priority 3', () => {
        const raw: RawGitHubEvent = {
          source: 'github',
          action: 'issue_assigned',
          data: { number: 15, labels: [{ name: 'coderabbit' }] },
        }
        const event = router.classifyEvent(raw)!
        expect(event.type).toBe('CODERABBIT_TASK')
        const route = router.routeEvent(event)
        expect(route.destination).toBe('queue')
        expect(route.priority).toBe(3)
      })
    })

    describe('burst processing', () => {
      it('handles 50+ events without errors', () => {
        const events = Array.from({ length: 60 }, (_, i) => ({
          source: 'github' as const,
          action: 'pr_assigned' as const,
          data: { number: i + 1 },
        }))

        const classified = events.map((raw) => router.classifyEvent(raw))
        expect(classified).toHaveLength(60)
        expect(classified.every((e) => e !== null)).toBe(true)

        const routed = classified.map((e) => router.routeEvent(e!))
        expect(routed.every((r) => r.destination === 'queue')).toBe(true)
      })

      it('deduplication still works under burst load', () => {
        const keys = Array.from({ length: 50 }, (_, i) =>
          router.generateIdempotencyKey('NEW_TASK', `issue-${i}`)
        )
        keys.forEach((key) => router.markSeen(key))
        expect(keys.every((key) => router.isDuplicate(key))).toBe(true)
        expect(router.isDuplicate(router.generateIdempotencyKey('NEW_TASK', 'issue-999'))).toBe(
          false
        )
      })

      it('classifies mixed event types in sequence', () => {
        const raws: RawEvent[] = [
          { source: 'github', action: 'pr_assigned', data: { number: 1 } },
          { source: 'github', action: 'pr_reassigned', data: { number: 2 } },
          { source: 'github', action: 'issue_assigned', data: { number: 3 } },
          { source: 'notion', action: 'task_assigned', data: { id: 'n1' } },
          { source: 'slack', action: 'plan_approved', data: { ticketId: 't1' } },
          { source: 'slack', action: 'plan_rejected', data: { ticketId: 't2' } },
          { source: 'slack', action: 'review_comments_selected', data: { prUrl: 'url1' } },
          { source: 'slack', action: 'escalation_response', data: { ticketId: 't3' } },
        ]

        const expectedTypes = [
          'REVIEW_REQUEST',
          'RE_REVIEW',
          'NEW_TASK',
          'NEW_TASK',
          'PLAN_APPROVED',
          'PLAN_REJECTED',
          'REVIEW_COMMENTS_SELECTED',
          'ESCALATION_RESPONSE',
        ]

        const classified = raws.map((raw) => router.classifyEvent(raw))
        expect(classified.map((e) => e!.type)).toEqual(expectedTypes)
      })
    })

    describe('constructor options', () => {
      it('uses default 1-hour idempotency window when no options given', () => {
        const defaultRouter = new EventRouter()
        const windowMs = (defaultRouter as unknown as { idempotencyWindowMs: number })
          .idempotencyWindowMs
        expect(windowMs).toBe(60 * 60 * 1000)
      })

      it('accepts custom idempotency window', () => {
        const customRouter = new EventRouter({ idempotencyWindowMs: 30000 })
        const windowMs = (customRouter as unknown as { idempotencyWindowMs: number })
          .idempotencyWindowMs
        expect(windowMs).toBe(30000)
      })

      it('accepts empty options object', () => {
        const emptyOptsRouter = new EventRouter({})
        const windowMs = (emptyOptsRouter as unknown as { idempotencyWindowMs: number })
          .idempotencyWindowMs
        expect(windowMs).toBe(60 * 60 * 1000)
      })
    })
  })
})
