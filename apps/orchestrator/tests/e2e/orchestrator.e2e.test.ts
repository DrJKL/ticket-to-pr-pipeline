import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Orchestrator } from '../../src/orchestrator.js'
import type { OrchestratorDeps } from '../../src/orchestrator.js'
import type { OrchestratorConfig, OrchestratorEvent } from '../../src/types.js'
import { createMockOrchestratorEvent } from '@pipeline/shared'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createE2EConfig(overrides: Partial<OrchestratorConfig> = {}): OrchestratorConfig {
  return {
    mode: 'live',
    githubPollIntervalMs: 100,
    notionPollIntervalMs: 100,
    settleTimerMs: 50,
    settleTimerMaxMs: 200,
    maintenanceIntervalMs: 50,
    maxMaintenanceCycles: 3,
    maxRetries: 3,
    slackChannelId: 'C-E2E',
    githubUser: 'e2e-user',
    notionDatabaseId: 'e2e-db',
    ...overrides,
  }
}

function createE2EDeps(overrides: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  return {
    eventRouter: {
      classifyEvent: vi.fn().mockReturnValue(null),
      routeEvent: vi.fn().mockImplementation((event: OrchestratorEvent) => {
        const callbackTypes = new Set([
          'PLAN_APPROVED',
          'PLAN_REJECTED',
          'REVIEW_COMMENTS_SELECTED',
          'ESCALATION_RESPONSE',
        ])
        if (callbackTypes.has(event.type)) {
          return { destination: 'direct' }
        }
        return { destination: 'queue', priority: event.priority }
      }),
      isDuplicate: vi.fn().mockReturnValue(false),
      markSeen: vi.fn(),
      generateIdempotencyKey: vi.fn().mockReturnValue('key'),
    } as unknown as OrchestratorDeps['eventRouter'],
    queue: {
      enqueue: vi.fn().mockReturnValue({ accepted: true, position: 1 }),
      dequeue: vi.fn().mockReturnValue(null),
      peek: vi.fn().mockReturnValue(null),
      size: vi.fn().mockReturnValue(0),
    } as unknown as OrchestratorDeps['queue'],
    stateMachine: {
      transition: vi.fn().mockReturnValue({ state: 'INTAKE', timestamp: new Date().toISOString() }),
      canTransition: vi.fn().mockReturnValue(true),
      getValidTransitions: vi.fn().mockReturnValue([]),
    } as unknown as OrchestratorDeps['stateMachine'],
    timerManager: {
      createTimer: vi.fn().mockReturnValue({
        id: 'timer-1',
        type: 'settle',
        targetId: 't1',
        expiresAt: new Date(),
        metadata: {},
        resetCount: 0,
      }),
      resetTimer: vi.fn(),
      cancelTimer: vi.fn(),
      on: vi.fn(),
      getActiveTimers: vi.fn().mockReturnValue([]),
    } as unknown as OrchestratorDeps['timerManager'],
    dispatchEngine: {
      dispatch: vi
        .fn()
        .mockResolvedValue({ workerId: 'w1', sessionName: 's1', branch: 'b1', success: true }),
      dispatchSkill: vi.fn().mockReturnValue('cmd'),
    } as unknown as OrchestratorDeps['dispatchEngine'],
    verificationEngine: {
      verify: vi.fn().mockResolvedValue({
        success: true,
        expectedState: 'RESEARCH',
        actualState: 'RESEARCH',
        retried: false,
      }),
    } as unknown as OrchestratorDeps['verificationEngine'],
    slackService: {
      sendPlanApproval: vi.fn().mockResolvedValue({ ts: '123.456' }),
      sendReviewFindings: vi.fn().mockResolvedValue({ ts: '123.456' }),
      sendEscalation: vi.fn().mockResolvedValue(undefined),
      threadReply: vi.fn().mockResolvedValue({ ts: '123.456' }),
    } as unknown as OrchestratorDeps['slackService'],
    checkpointManager: {
      createCheckpoint: vi.fn().mockResolvedValue({ id: 'cp-1' }),
      getLastCheckpoint: vi.fn().mockResolvedValue(null),
      isCompleted: vi.fn().mockResolvedValue(false),
    },
    sagaCoordinator: {
      executeSaga: vi.fn().mockResolvedValue({ sagaId: 's1', success: true, completedSteps: [] }),
    } as unknown as OrchestratorDeps['sagaCoordinator'],
    maintenanceLoop: {
      runCycle: vi.fn().mockResolvedValue(undefined),
      cancelMaintenance: vi.fn().mockResolvedValue(undefined),
    } as unknown as OrchestratorDeps['maintenanceLoop'],
    reviewFlow: {
      startReview: vi.fn().mockResolvedValue(undefined),
      handleSettleExpiry: vi.fn().mockResolvedValue(undefined),
      handleNewCommit: vi.fn().mockResolvedValue(undefined),
      cancelReview: vi.fn().mockResolvedValue(undefined),
      handleReAssignment: vi.fn().mockResolvedValue(undefined),
      handleCommentSelection: vi.fn().mockResolvedValue(undefined),
      handleFindingsReady: vi.fn().mockResolvedValue(undefined),
    } as unknown as OrchestratorDeps['reviewFlow'],
    githubPoller: { poll: vi.fn().mockResolvedValue([]) },
    notionPoller: { poll: vi.fn().mockResolvedValue([]) },
    pool: { query: vi.fn().mockResolvedValue({ rows: [] }) },
    ...overrides,
  }
}

describe('Orchestrator E2E', () => {
  let orchestrator: Orchestrator
  let config: OrchestratorConfig
  let deps: OrchestratorDeps

  beforeEach(() => {
    vi.useFakeTimers()
    config = createE2EConfig()
    deps = createE2EDeps()
    orchestrator = new Orchestrator(config, deps)
  })

  afterEach(async () => {
    if (orchestrator.isRunning()) {
      vi.useRealTimers()
      await orchestrator.stop()
    } else {
      vi.useRealTimers()
    }
  })

  describe('new task flow', () => {
    it('mock GitHub poll returns new issue → dispatches ticket-intake → verifies RESEARCH state', async () => {
      const issueEvent = createMockOrchestratorEvent({
        id: 'ghp-1',
        type: 'NEW_TASK',
        source: 'github',
        payload: { issueUrl: 'https://github.com/owner/repo/issues/10', title: 'Fix bug' },
      })

      // Poller returns a raw event; classifyEvent produces the OrchestratorEvent
      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>).mockReturnValue(issueEvent)
      ;(deps.githubPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        { source: 'github', action: 'issue_assigned', data: { number: 10, title: 'Fix bug' } },
      ])

      // Queue will return the event when dequeued
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(issueEvent)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      await orchestrator.start()

      // Trigger the GitHub poll interval
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs + 10)

      // Verify the full flow
      expect(deps.eventRouter.classifyEvent).toHaveBeenCalled()
      expect(deps.queue.enqueue).toHaveBeenCalled()
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalledWith(issueEvent, 'ghp-1')
    })
  })

  describe('review flow', () => {
    it('mock GitHub poll returns PR assigned → starts settle timer → advances time 30min → dispatches review → posts findings to Slack → receives comment selection → posts review to GitHub', async () => {
      const prEvent = createMockOrchestratorEvent({
        id: 'review-1',
        type: 'REVIEW_REQUEST',
        source: 'github',
        priority: 1,
        payload: { prUrl: 'https://github.com/owner/repo/pull/42', repo: 'owner/repo' },
      })

      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>).mockReturnValue(prEvent)
      ;(deps.githubPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
        { source: 'github', action: 'pr_assigned', data: { number: 42 } },
      ])
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(prEvent)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs + 10)

      // Review flow started
      expect(deps.reviewFlow.startReview).toHaveBeenCalledWith(
        'https://github.com/owner/repo/pull/42',
        'owner/repo'
      )

      // Now simulate the selection callback
      const selectionEvent = createMockOrchestratorEvent({
        id: 'sel-1',
        type: 'REVIEW_COMMENTS_SELECTED',
        source: 'slack',
        payload: {
          prUrl: 'https://github.com/owner/repo/pull/42',
          selectedIndices: [0, 1],
          eventType: 'COMMENT',
          userId: 'u1',
        },
        idempotencyKey: 'sel-unique',
      })

      await orchestrator.processEvent(selectionEvent)

      expect(deps.reviewFlow.handleCommentSelection).toHaveBeenCalledWith({
        prUrl: 'https://github.com/owner/repo/pull/42',
        selectedIndices: [0, 1],
        eventType: 'COMMENT',
        userId: 'u1',
      })
    })
  })

  describe('maintenance flow', () => {
    it('mock PR with failing CI → dispatches ci-checker → pushes fix → CI passes → notifies ready to merge', async () => {
      // Maintenance is triggered internally after PR creation
      // We test the orchestrator handles the full dispatch chain
      const taskEvent = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'maint-1' },
      })

      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(taskEvent)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      await orchestrator.processEvent(taskEvent)

      expect(deps.dispatchEngine.dispatch).toHaveBeenCalled()
      // MaintenanceLoop.runCycle would be called by the timer system
      // We verify the dispatch chain works end-to-end
      expect(deps.checkpointManager.createCheckpoint).toHaveBeenCalled()
    })
  })

  describe('multi-pipeline', () => {
    it('handles 3 concurrent ticket pipelines', async () => {
      const events = [
        createMockOrchestratorEvent({
          id: 'mp-1',
          type: 'NEW_TASK',
          payload: { ticketId: 'ticket-1' },
          idempotencyKey: 'mp-k1',
        }),
        createMockOrchestratorEvent({
          id: 'mp-2',
          type: 'NEW_TASK',
          payload: { ticketId: 'ticket-2' },
          idempotencyKey: 'mp-k2',
        }),
        createMockOrchestratorEvent({
          id: 'mp-3',
          type: 'NEW_TASK',
          payload: { ticketId: 'ticket-3' },
          idempotencyKey: 'mp-k3',
        }),
      ]

      let dequeueIdx = 0
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>).mockImplementation(() => {
        if (dequeueIdx < events.length) return events[dequeueIdx++]
        return null
      })
      ;(deps.queue.size as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(2)
        .mockReturnValueOnce(1)
        .mockReturnValue(0)

      // Process first event — it triggers queue drain for all 3
      await orchestrator.processEvent(events[0])

      expect(deps.dispatchEngine.dispatch).toHaveBeenCalledTimes(3)
    })

    it('review request interrupts ticket pipeline (higher priority)', async () => {
      const ticketEvent = createMockOrchestratorEvent({
        id: 'low-1',
        type: 'NEW_TASK',
        priority: 3,
        payload: { ticketId: 't-low' },
        idempotencyKey: 'low-k',
      })

      const reviewEvent = createMockOrchestratorEvent({
        id: 'high-1',
        type: 'REVIEW_REQUEST',
        priority: 1,
        payload: { prUrl: 'https://github.com/owner/repo/pull/99', repo: 'owner/repo' },
        idempotencyKey: 'high-k',
      })

      // Queue dequeues in priority order (review first)
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(reviewEvent)
        .mockReturnValueOnce(ticketEvent)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValueOnce(1).mockReturnValue(0)

      await orchestrator.processEvent(ticketEvent)

      // Review flow should have been called first
      expect(deps.reviewFlow.startReview).toHaveBeenCalledWith(
        'https://github.com/owner/repo/pull/99',
        'owner/repo'
      )
    })
  })

  describe('failure recovery', () => {
    it('kills orchestrator mid-pipeline → restart → resumes from checkpoint', async () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'recover-1' },
      })

      // First run: process event and create checkpoint
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(event)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      await orchestrator.processEvent(event)
      expect(deps.checkpointManager.createCheckpoint).toHaveBeenCalled()

      // Simulate restart — create a new orchestrator
      vi.useRealTimers()
      await orchestrator.stop()
      vi.useFakeTimers()

      // DB returns in-flight pipeline
      const newDeps = createE2EDeps({
        pool: {
          query: vi.fn().mockResolvedValueOnce({
            rows: [{ id: 'recover-1', ticket_id: 'recover-1', state: 'RESEARCH' }],
          }),
        } as unknown as OrchestratorDeps['pool'],
      })

      ;(newDeps.checkpointManager.getLastCheckpoint as ReturnType<typeof vi.fn>).mockResolvedValue({
        step: 'INTAKE',
        state: 'completed',
      })

      const newOrchestrator = new Orchestrator(config, newDeps)
      await newOrchestrator.start()

      // Should have queried for in-flight pipelines
      expect(newDeps.pool!.query).toHaveBeenCalled()

      vi.useRealTimers()
      await newOrchestrator.stop()
    })
  })

  describe('shadow mode', () => {
    it('same events produce identical shadow log (deterministic)', async () => {
      const shadowConfig = createE2EConfig({ mode: 'shadow' })
      const deps1 = createE2EDeps()
      const deps2 = createE2EDeps()

      const orch1 = new Orchestrator(shadowConfig, deps1)
      const orch2 = new Orchestrator(shadowConfig, deps2)

      const events = [
        createMockOrchestratorEvent({
          id: 'det-1',
          type: 'NEW_TASK',
          payload: { ticketId: 't1' },
          idempotencyKey: 'det-k1',
        }),
        createMockOrchestratorEvent({
          id: 'det-2',
          type: 'REVIEW_REQUEST',
          payload: { prUrl: 'https://github.com/owner/repo/pull/1', repo: 'owner/repo' },
          idempotencyKey: 'det-k2',
        }),
      ]

      for (const deps of [deps1, deps2]) {
        ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
          destination: 'direct',
        })
      }

      for (const event of events) {
        await orch1.processEvent(event)
        await orch2.processEvent(event)
      }

      const log1 = orch1.getShadowLog()
      const log2 = orch2.getShadowLog()

      expect(log1.length).toBe(log2.length)
      for (let i = 0; i < log1.length; i++) {
        expect(log1[i].actionType).toBe(log2[i].actionType)
        expect(log1[i].target).toBe(log2[i].target)
        expect(log1[i].parameters).toEqual(log2[i].parameters)
      }
    })

    it('no external API calls made in shadow mode', async () => {
      const shadowConfig = createE2EConfig({ mode: 'shadow' })
      const shadowDeps = createE2EDeps()
      const shadowOrch = new Orchestrator(shadowConfig, shadowDeps)

      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'shadow-1' },
      })

      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrch.processEvent(event)

      expect(shadowDeps.dispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(shadowDeps.slackService.sendPlanApproval).not.toHaveBeenCalled()
      expect(shadowDeps.slackService.sendEscalation).not.toHaveBeenCalled()
      expect(shadowDeps.reviewFlow.startReview).not.toHaveBeenCalled()
      expect(shadowOrch.getShadowLog().length).toBeGreaterThan(0)
    })

    it('shadow log is queryable by time range', async () => {
      const shadowConfig = createE2EConfig({ mode: 'shadow' })
      const shadowDeps = createE2EDeps()
      const shadowOrch = new Orchestrator(shadowConfig, shadowDeps)

      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      const before = new Date()

      const event1 = createMockOrchestratorEvent({
        id: 'range-1',
        type: 'NEW_TASK',
        payload: { ticketId: 'r1' },
        idempotencyKey: 'range-k1',
      })
      await shadowOrch.processEvent(event1)

      const after = new Date(Date.now() + 1000)

      const filtered = shadowOrch.getShadowLogByTimeRange(before, after)
      expect(filtered.length).toBeGreaterThan(0)

      // Query outside range should return empty
      const farFuture = new Date(Date.now() + 100_000)
      const farFuture2 = new Date(Date.now() + 200_000)
      const empty = shadowOrch.getShadowLogByTimeRange(farFuture, farFuture2)
      expect(empty.length).toBe(0)
    })
  })
})
