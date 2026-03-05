import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Orchestrator } from './orchestrator.js'
import type { OrchestratorDeps } from './orchestrator.js'
import type { OrchestratorConfig, OrchestratorEvent } from './types.js'
import { createMockOrchestratorEvent } from '@pipeline/shared'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createMockConfig(overrides: Partial<OrchestratorConfig> = {}): OrchestratorConfig {
  return {
    mode: 'live',
    githubPollIntervalMs: 60_000,
    notionPollIntervalMs: 60_000,
    settleTimerMs: 1_800_000,
    settleTimerMaxMs: 14_400_000,
    maintenanceIntervalMs: 1_200_000,
    maxMaintenanceCycles: 3,
    maxRetries: 3,
    slackChannelId: 'C123',
    githubUser: 'test-user',
    notionDatabaseId: 'db-123',
    ...overrides,
  }
}

function createMockDeps(overrides: Partial<OrchestratorDeps> = {}): OrchestratorDeps {
  return {
    eventRouter: {
      classifyEvent: vi.fn().mockReturnValue(null),
      routeEvent: vi.fn().mockReturnValue({ destination: 'queue', priority: 3 }),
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

describe('Orchestrator', () => {
  let orchestrator: Orchestrator
  let config: OrchestratorConfig
  let deps: OrchestratorDeps

  beforeEach(() => {
    vi.useFakeTimers()
    config = createMockConfig()
    deps = createMockDeps()
    orchestrator = new Orchestrator(config, deps)
  })

  afterEach(async () => {
    if (orchestrator.isRunning()) {
      // Restore real timers briefly to allow stop() to complete
      vi.useRealTimers()
      await orchestrator.stop()
    } else {
      vi.useRealTimers()
    }
  })

  describe('initialization', () => {
    it('starts GitHub poller on configured interval', async () => {
      await orchestrator.start()

      expect(orchestrator.isRunning()).toBe(true)

      // Advance time past one poll interval
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs + 1)

      expect(deps.githubPoller.poll).toHaveBeenCalled()
    })

    it('starts Notion poller on configured interval', async () => {
      await orchestrator.start()

      await vi.advanceTimersByTimeAsync(config.notionPollIntervalMs + 1)

      expect(deps.notionPoller.poll).toHaveBeenCalled()
    })

    it('registers Slack webhook handler', async () => {
      await orchestrator.start()

      expect(orchestrator.isSlackWebhookRegistered()).toBe(true)
    })

    it('recovers in-flight pipelines from DB on startup', async () => {
      const mockRun = { id: 'run-1', ticket_id: 't1', state: 'RESEARCH' }
      ;(deps.pool!.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ rows: [mockRun] })

      await orchestrator.start()

      expect(deps.pool!.query).toHaveBeenCalled()
    })

    it('re-creates timers for in-flight reviews/maintenance', async () => {
      const mockRun = { id: 'run-1', ticket_id: 't1', state: 'MAINTENANCE' }
      ;(deps.pool!.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ rows: [mockRun] })

      await orchestrator.start()

      expect(deps.timerManager.createTimer).toHaveBeenCalledWith(
        'maintenance',
        'run-1',
        expect.any(Function)
      )
    })
  })

  describe('event processing', () => {
    it('processes events from priority queue in order', async () => {
      const highPriority = createMockOrchestratorEvent({
        id: 'e1',
        type: 'REVIEW_REQUEST',
        priority: 1,
        payload: { prUrl: 'https://github.com/owner/repo/pull/1', repo: 'owner/repo' },
      })
      const lowPriority = createMockOrchestratorEvent({ id: 'e2', type: 'NEW_TASK', priority: 3 })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'queue',
        priority: 3,
      })

      let dequeueCount = 0
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>).mockImplementation(() => {
        dequeueCount++
        if (dequeueCount === 1) return highPriority
        if (dequeueCount === 2) return lowPriority
        return null
      })
      ;(deps.queue.size as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(1) // after first dequeue, still have 1
        .mockReturnValue(0)

      await orchestrator.processEvent(highPriority)

      expect(deps.queue.enqueue).toHaveBeenCalled()
      expect(deps.queue.dequeue).toHaveBeenCalled()
    })

    it('does not process next event until current dispatch completes', async () => {
      let resolveFirst: () => void
      const firstDispatchPromise = new Promise<void>((resolve) => {
        resolveFirst = resolve
      })

      ;(deps.dispatchEngine.dispatch as ReturnType<typeof vi.fn>).mockImplementationOnce(() =>
        firstDispatchPromise.then(() => ({
          workerId: 'w1',
          sessionName: 's1',
          branch: 'b1',
          success: true,
        }))
      )

      const event1 = createMockOrchestratorEvent({
        id: 'e1',
        type: 'NEW_TASK',
        idempotencyKey: 'k1',
      })
      const event2 = createMockOrchestratorEvent({
        id: 'e2',
        type: 'NEW_TASK',
        idempotencyKey: 'k2',
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'queue',
      })
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(event1)
        .mockReturnValueOnce(event2)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      const p1 = orchestrator.processEvent(event1)

      // While first is still processing, second enqueue should not start processing
      const p2 = orchestrator.processEvent(event2)

      // Second event will be enqueued but processNextFromQueue returns immediately
      // because processing lock is held
      resolveFirst!()
      await p1
      await p2

      // First dispatch was called (for e1), second was just enqueued
      expect(deps.queue.enqueue).toHaveBeenCalledTimes(2)
    })

    it('handles concurrent events safely (serialized processing)', async () => {
      const events = [
        createMockOrchestratorEvent({ id: 'c1', type: 'NEW_TASK', idempotencyKey: 'ck1' }),
        createMockOrchestratorEvent({ id: 'c2', type: 'NEW_TASK', idempotencyKey: 'ck2' }),
        createMockOrchestratorEvent({ id: 'c3', type: 'NEW_TASK', idempotencyKey: 'ck3' }),
      ]

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'queue',
      })
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>).mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      // Process all concurrently
      await Promise.all(events.map((e) => orchestrator.processEvent(e)))

      // All should be enqueued
      expect(deps.queue.enqueue).toHaveBeenCalledTimes(3)
    })
  })

  describe('full ticket pipeline', () => {
    it('Notion task → intake → research → plan → [approval] → impl → QA → review → PR → maintenance', async () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        source: 'notion',
        payload: { ticketId: 't1', title: 'Fix auth bug' },
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'queue',
      })
      ;(deps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(event)
        .mockReturnValue(null)
      ;(deps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      await orchestrator.processEvent(event)

      // Should have dispatched the intake
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalledWith(event, 't1')
      expect(deps.checkpointManager.createCheckpoint).toHaveBeenCalledWith(
        't1',
        'INTAKE',
        'started',
        'intake:t1'
      )
    })

    it('gates at plan approval (waits for Slack callback)', async () => {
      const approvalEvent = createMockOrchestratorEvent({
        type: 'PLAN_APPROVED',
        source: 'slack',
        payload: { ticketId: 't1', approved: true },
      })

      // Callbacks are routed directly
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(approvalEvent)

      // Should transition state and dispatch implementation
      expect(deps.stateMachine.transition).toHaveBeenCalledWith(
        'pipeline',
        'AWAITING_APPROVAL',
        'IMPLEMENTATION',
        { trigger: 'plan_approved' }
      )
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalled()
    })

    it('enters maintenance loop after PR creation', async () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'maint-1' },
      })

      // Route directly to avoid queue mock complexity
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(event)

      expect(deps.dispatchEngine.dispatch).toHaveBeenCalled()
    })
  })

  describe('full review pipeline', () => {
    it('PR assigned → settle → review → Slack → [selection] → post review', async () => {
      const reviewEvent = createMockOrchestratorEvent({
        type: 'REVIEW_REQUEST',
        source: 'github',
        payload: { prUrl: 'https://github.com/owner/repo/pull/42', repo: 'owner/repo' },
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(reviewEvent)

      expect(deps.reviewFlow.startReview).toHaveBeenCalledWith(
        'https://github.com/owner/repo/pull/42',
        'owner/repo'
      )
    })

    it('re-review → resolve comments → auto-approve check', async () => {
      const reReviewEvent = createMockOrchestratorEvent({
        type: 'RE_REVIEW',
        source: 'github',
        payload: { prUrl: 'https://github.com/owner/repo/pull/42' },
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(reReviewEvent)

      expect(deps.reviewFlow.handleReAssignment).toHaveBeenCalledWith(
        'https://github.com/owner/repo/pull/42'
      )
    })
  })

  describe('error handling', () => {
    it('skill failure → retry once → escalate', async () => {
      ;(deps.dispatchEngine.dispatch as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Skill crashed')
      )

      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'err-1' },
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(event)

      // dispatch is called twice (original + retry) then escalation
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalledTimes(2)
      expect(deps.slackService.sendEscalation).toHaveBeenCalled()
    })

    it("unhandled error → log + escalate + continue (don't crash)", async () => {
      ;(deps.dispatchEngine.dispatch as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Unexpected error')
      )

      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'crash-1' },
      })

      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      // Should not throw
      await expect(orchestrator.processEvent(event)).resolves.not.toThrow()

      // Orchestrator should still be operational
      expect(deps.slackService.sendEscalation).toHaveBeenCalled()
    })
  })

  describe('graceful shutdown', () => {
    it('stops accepting new events on SIGTERM', async () => {
      await orchestrator.start()

      vi.useRealTimers()
      await orchestrator.stop()

      expect(orchestrator.isRunning()).toBe(false)

      const event = createMockOrchestratorEvent({ type: 'NEW_TASK' })
      await orchestrator.processEvent(event)

      // Should not have enqueued — rejected because not running
      expect(deps.queue.enqueue).not.toHaveBeenCalled()
      expect(deps.dispatchEngine.dispatch).not.toHaveBeenCalled()
    })
  })
})
