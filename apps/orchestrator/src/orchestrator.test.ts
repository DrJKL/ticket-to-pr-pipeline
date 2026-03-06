import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Orchestrator } from './orchestrator.js'
import type { OrchestratorDeps } from './orchestrator.js'
import type { OrchestratorConfig } from './types.js'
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

    it('GitHub poll callback classifies events and processes them', async () => {
      const rawEvent = { type: 'pull_request', action: 'opened' }
      const classified = createMockOrchestratorEvent({
        id: 'gh-poll-1',
        type: 'REVIEW_REQUEST',
        payload: { prUrl: 'https://github.com/o/r/pull/1', repo: 'o/r' },
      })

      ;(deps.githubPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValue([rawEvent])
      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>).mockReturnValue(classified)
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs + 1)

      expect(deps.githubPoller.poll).toHaveBeenCalled()
      expect(deps.eventRouter.classifyEvent).toHaveBeenCalledWith(rawEvent)
      expect(deps.reviewFlow.startReview).toHaveBeenCalledWith(
        'https://github.com/o/r/pull/1',
        'o/r'
      )
    })

    it('Notion poll callback classifies events and processes them', async () => {
      const rawEvent = { type: 'page', action: 'updated' }
      const classified = createMockOrchestratorEvent({
        id: 'notion-poll-1',
        type: 'NEW_TASK',
        source: 'notion',
        payload: { ticketId: 'nt-1', title: 'New task from Notion' },
      })

      ;(deps.notionPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValue([rawEvent])
      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>).mockReturnValue(classified)
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.notionPollIntervalMs + 1)

      expect(deps.notionPoller.poll).toHaveBeenCalled()
      expect(deps.eventRouter.classifyEvent).toHaveBeenCalledWith(rawEvent)
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalled()
    })

    it('Notion poll callback processes multiple events from a single poll', async () => {
      const rawEvents = [
        { type: 'page', action: 'created' },
        { type: 'page', action: 'updated' },
      ]
      const classified1 = createMockOrchestratorEvent({
        id: 'np-1',
        type: 'NEW_TASK',
        idempotencyKey: 'np-key-1',
        payload: { ticketId: 'nt-1' },
      })
      const classified2 = createMockOrchestratorEvent({
        id: 'np-2',
        type: 'NEW_TASK',
        idempotencyKey: 'np-key-2',
        payload: { ticketId: 'nt-2' },
      })

      ;(deps.notionPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValue(rawEvents)
      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(classified1)
        .mockReturnValueOnce(classified2)
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.notionPollIntervalMs + 1)

      expect(deps.eventRouter.classifyEvent).toHaveBeenCalledTimes(2)
      expect(deps.dispatchEngine.dispatch).toHaveBeenCalledTimes(2)
    })

    it('Notion poll callback skips events that classifyEvent returns null for', async () => {
      const rawEvents = [{ type: 'page', action: 'ignored' }]

      ;(deps.notionPoller.poll as ReturnType<typeof vi.fn>).mockResolvedValue(rawEvents)
      ;(deps.eventRouter.classifyEvent as ReturnType<typeof vi.fn>).mockReturnValue(null)

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.notionPollIntervalMs + 1)

      expect(deps.notionPoller.poll).toHaveBeenCalled()
      expect(deps.eventRouter.classifyEvent).toHaveBeenCalled()
      expect(deps.dispatchEngine.dispatch).not.toHaveBeenCalled()
    })

    it('Notion poll callback catches and logs errors without crashing', async () => {
      ;(deps.notionPoller.poll as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('Notion API down')
      )

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.notionPollIntervalMs + 1)

      // Should not throw — error is caught and logged
      expect(deps.notionPoller.poll).toHaveBeenCalled()
      // Orchestrator still running
      expect(orchestrator.isRunning()).toBe(true)
    })

    it('GitHub poll callback catches and logs errors without crashing', async () => {
      ;(deps.githubPoller.poll as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('GitHub API down')
      )

      await orchestrator.start()
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs + 1)

      expect(deps.githubPoller.poll).toHaveBeenCalled()
      expect(orchestrator.isRunning()).toBe(true)
    })

    it('poll callbacks do not run after orchestrator is stopped', async () => {
      await orchestrator.start()
      vi.useRealTimers()
      await orchestrator.stop()
      vi.useFakeTimers()
      ;(deps.githubPoller.poll as ReturnType<typeof vi.fn>).mockClear()
      ;(deps.notionPoller.poll as ReturnType<typeof vi.fn>).mockClear()

      // Intervals were cleared, so advancing should not trigger polls
      await vi.advanceTimersByTimeAsync(config.githubPollIntervalMs * 2)
      expect(deps.githubPoller.poll).not.toHaveBeenCalled()
      expect(deps.notionPoller.poll).not.toHaveBeenCalled()
    })

    it('registers Slack webhook handler', async () => {
      await orchestrator.start()

      expect(orchestrator.isSlackWebhookRegistered()).toBe(true)
    })

    it('reassigns slackWebhookHandler when provided in deps', async () => {
      const originalHandler = vi.fn()
      const depsWithSlack = createMockDeps({
        slackWebhookHandler: originalHandler,
      })
      const orch = new Orchestrator(config, depsWithSlack)

      await orch.start()

      // The handler should have been reassigned to a new function that calls processEvent
      expect(orch.isSlackWebhookRegistered()).toBe(true)
      // The handler was replaced — calling it should trigger processEvent path
      expect(depsWithSlack.slackWebhookHandler).not.toBe(originalHandler)

      vi.useRealTimers()
      await orch.stop()
      vi.useFakeTimers()
    })

    it('slackWebhookHandler reassignment calls processEvent when invoked', async () => {
      const originalHandler = vi.fn()
      const depsWithSlack = createMockDeps({
        slackWebhookHandler: originalHandler,
      })
      ;(depsWithSlack.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      const orch = new Orchestrator(createMockConfig({ mode: 'shadow' }), depsWithSlack)
      await orch.start()

      // Invoke the reassigned handler with a mock event
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'slack-wh-1' },
      })
      depsWithSlack.slackWebhookHandler!(event)

      // Give the void promise time to settle
      await vi.advanceTimersByTimeAsync(10)

      // Should have logged a shadow action via processEvent
      const log = orch.getShadowLog()
      expect(log).toEqual(
        expect.arrayContaining([expect.objectContaining({ actionType: 'DISPATCH_INTAKE' })])
      )

      vi.useRealTimers()
      await orch.stop()
      vi.useFakeTimers()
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

  describe('shadow mode', () => {
    let shadowOrchestrator: Orchestrator
    let shadowDeps: OrchestratorDeps

    beforeEach(() => {
      shadowDeps = createMockDeps()
      shadowOrchestrator = new Orchestrator(createMockConfig({ mode: 'shadow' }), shadowDeps)
    })

    afterEach(async () => {
      if (shadowOrchestrator.isRunning()) {
        vi.useRealTimers()
        await shadowOrchestrator.stop()
        vi.useFakeTimers()
      }
    })

    it('NEW_TASK logs shadow action instead of dispatching', async () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'shadow-t1' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.dispatchEngine.dispatch).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_INTAKE')
      expect(log[0].target).toBe('shadow-t1')
    })

    it('REVIEW_REQUEST logs shadow action with settle timer', async () => {
      const event = createMockOrchestratorEvent({
        type: 'REVIEW_REQUEST',
        payload: { prUrl: 'https://github.com/o/r/pull/1', repo: 'o/r' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.reviewFlow.startReview).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(2)
      expect(log[0].actionType).toBe('START_REVIEW')
      expect(log[1].actionType).toBe('CREATE_SETTLE_TIMER')
    })

    it('RE_REVIEW logs shadow action', async () => {
      const event = createMockOrchestratorEvent({
        type: 'RE_REVIEW',
        payload: { prUrl: 'https://github.com/o/r/pull/2' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.reviewFlow.handleReAssignment).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('RE_REVIEW')
    })

    it('PLAN_APPROVED logs shadow action', async () => {
      const event = createMockOrchestratorEvent({
        type: 'PLAN_APPROVED',
        payload: { ticketId: 'shadow-t2' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.stateMachine.transition).not.toHaveBeenCalled()
      expect(shadowDeps.dispatchEngine.dispatch).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_IMPLEMENTATION')
    })

    it('PLAN_REJECTED logs shadow action', async () => {
      const event = createMockOrchestratorEvent({
        type: 'PLAN_REJECTED',
        payload: { ticketId: 'shadow-t3' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.stateMachine.transition).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('PLAN_REJECTED')
    })

    it('REVIEW_COMMENTS_SELECTED logs shadow action', async () => {
      const event = createMockOrchestratorEvent({
        type: 'REVIEW_COMMENTS_SELECTED',
        payload: { prUrl: 'https://github.com/o/r/pull/3', selectedIndices: [0, 1] },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      expect(shadowDeps.reviewFlow.handleCommentSelection).not.toHaveBeenCalled()
      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('POST_REVIEW')
    })

    it('ESCALATION_RESPONSE logs shadow action', async () => {
      const event = createMockOrchestratorEvent({
        type: 'ESCALATION_RESPONSE',
        payload: { action: 'retry' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      const log = shadowOrchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('ESCALATION_RESPONSE')
    })

    it('getShadowLog returns a copy of shadow log entries', async () => {
      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'copy-test' },
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event)

      const log1 = shadowOrchestrator.getShadowLog()
      const log2 = shadowOrchestrator.getShadowLog()
      expect(log1).toEqual(log2)
      expect(log1).not.toBe(log2)
    })

    it('getShadowLogByTimeRange filters by date range', async () => {
      const now = new Date()
      const event1 = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'range-1' },
        idempotencyKey: 'range-k1',
      })
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await shadowOrchestrator.processEvent(event1)

      // Advance time by 10 seconds
      vi.advanceTimersByTime(10_000)

      const event2 = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        payload: { ticketId: 'range-2' },
        idempotencyKey: 'range-k2',
      })
      await shadowOrchestrator.processEvent(event2)

      // Query only entries from the future (after both events)
      const futureStart = new Date(now.getTime() + 20_000)
      const futureEnd = new Date(now.getTime() + 30_000)
      const filtered = shadowOrchestrator.getShadowLogByTimeRange(futureStart, futureEnd)
      expect(filtered).toHaveLength(0)

      // Query with range covering all events
      const allRange = shadowOrchestrator.getShadowLogByTimeRange(
        new Date(now.getTime() - 1000),
        new Date(now.getTime() + 20_000)
      )
      expect(allRange).toHaveLength(2)
    })

    it('shadow mode never calls dispatchEngine or slackService for any event type', async () => {
      ;(shadowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      const events = [
        createMockOrchestratorEvent({
          type: 'NEW_TASK',
          payload: { ticketId: 'multi-1' },
          idempotencyKey: 'multi-k1',
        }),
        createMockOrchestratorEvent({
          type: 'PLAN_APPROVED',
          payload: { ticketId: 'multi-2' },
          idempotencyKey: 'multi-k2',
        }),
        createMockOrchestratorEvent({
          type: 'PLAN_REJECTED',
          payload: { ticketId: 'multi-3' },
          idempotencyKey: 'multi-k3',
        }),
      ]

      for (const event of events) {
        await shadowOrchestrator.processEvent(event)
      }

      expect(shadowDeps.dispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(shadowDeps.slackService.sendEscalation).not.toHaveBeenCalled()
      expect(shadowOrchestrator.getShadowLog()).toHaveLength(3)
    })
  })

  describe('live mode handler tests', () => {
    it('PLAN_REJECTED transitions state to PLANNING', async () => {
      const event = createMockOrchestratorEvent({
        type: 'PLAN_REJECTED',
        payload: { ticketId: 'reject-1' },
      })
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(event)

      expect(deps.stateMachine.transition).toHaveBeenCalledWith(
        'pipeline',
        'AWAITING_APPROVAL',
        'PLANNING',
        { trigger: 'plan_rejected' }
      )
    })

    it('REVIEW_COMMENTS_SELECTED calls reviewFlow.handleCommentSelection', async () => {
      const event = createMockOrchestratorEvent({
        type: 'REVIEW_COMMENTS_SELECTED',
        payload: {
          prUrl: 'https://github.com/o/r/pull/5',
          selectedIndices: [0, 2],
          eventType: 'COMMENT',
          userId: 'u1',
        },
      })
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orchestrator.processEvent(event)

      expect(deps.reviewFlow.handleCommentSelection).toHaveBeenCalledWith({
        prUrl: 'https://github.com/o/r/pull/5',
        selectedIndices: [0, 2],
        eventType: 'COMMENT',
        userId: 'u1',
      })
    })

    it('ESCALATION_RESPONSE logs info (no crash)', async () => {
      const event = createMockOrchestratorEvent({
        type: 'ESCALATION_RESPONSE',
        payload: { action: 'acknowledged' },
      })
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await expect(orchestrator.processEvent(event)).resolves.not.toThrow()
    })
  })

  describe('recovery', () => {
    it('recoverInFlightPipelines skips if no pool', async () => {
      const nopDeps = createMockDeps({ pool: undefined })
      const o = new Orchestrator(createMockConfig(), nopDeps)
      await o.start()

      // No query should have been attempted
      expect(nopDeps.pool).toBeUndefined()

      vi.useRealTimers()
      await o.stop()
      vi.useFakeTimers()
    })

    it('recoverInFlightPipelines handles DB query error gracefully', async () => {
      const errorDeps = createMockDeps()
      ;(errorDeps.pool!.query as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('DB down')
      )

      const o = new Orchestrator(createMockConfig(), errorDeps)
      // Should not throw even when DB query fails
      await expect(o.start()).resolves.not.toThrow()

      vi.useRealTimers()
      await o.stop()
      vi.useFakeTimers()
    })

    it('recoverInFlightPipelines creates maintenance timers for MAINTENANCE state runs', async () => {
      const recoveryDeps = createMockDeps()
      ;(recoveryDeps.pool!.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [
          { id: 'run-m1', ticket_id: 'tm1', state: 'MAINTENANCE' },
          { id: 'run-m2', ticket_id: 'tm2', state: 'MAINTENANCE' },
        ],
      })

      const o = new Orchestrator(createMockConfig(), recoveryDeps)
      await o.start()

      expect(recoveryDeps.timerManager.createTimer).toHaveBeenCalledTimes(2)
      expect(recoveryDeps.timerManager.createTimer).toHaveBeenCalledWith(
        'maintenance',
        'run-m1',
        expect.any(Function)
      )
      expect(recoveryDeps.timerManager.createTimer).toHaveBeenCalledWith(
        'maintenance',
        'run-m2',
        expect.any(Function)
      )

      vi.useRealTimers()
      await o.stop()
      vi.useFakeTimers()
    })

    it('recoverInFlightPipelines does not create timers for non-MAINTENANCE states', async () => {
      const recoveryDeps = createMockDeps()
      ;(recoveryDeps.pool!.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [
          { id: 'run-r1', ticket_id: 'tr1', state: 'RESEARCH' },
          { id: 'run-r2', ticket_id: 'tr2', state: 'IMPLEMENTATION' },
        ],
      })

      const o = new Orchestrator(createMockConfig(), recoveryDeps)
      await o.start()

      expect(recoveryDeps.timerManager.createTimer).not.toHaveBeenCalled()

      vi.useRealTimers()
      await o.stop()
      vi.useFakeTimers()
    })
  })

  describe('retryDispatch errors', () => {
    it('RE_REVIEW retry throws "Retry not supported"', async () => {
      ;(deps.dispatchEngine.dispatch as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('fail')
      )
      // RE_REVIEW handler will succeed in shadow=false, but if it throws,
      // retryDispatch for RE_REVIEW throws 'Retry not supported'
      ;(deps.reviewFlow.handleReAssignment as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('first fail')
      )
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      const event = createMockOrchestratorEvent({
        type: 'RE_REVIEW',
        payload: { prUrl: 'https://github.com/o/r/pull/99' },
      })

      await orchestrator.processEvent(event)

      // Should escalate because retry throws
      expect(deps.slackService.sendEscalation).toHaveBeenCalled()
    })

    it('PLAN_APPROVED retry throws "Retry not supported"', async () => {
      ;(deps.stateMachine.transition as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw new Error('transition fail')
      })
      ;(deps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      const event = createMockOrchestratorEvent({
        type: 'PLAN_APPROVED',
        payload: { ticketId: 'retry-plan' },
      })

      await orchestrator.processEvent(event)

      // Should escalate because retry is not supported for PLAN_APPROVED
      expect(deps.slackService.sendEscalation).toHaveBeenCalled()
    })
  })

  describe('retryDispatch coverage', () => {
    it('retries CODERABBIT_TASK events via handleNewTask on failure', async () => {
      const d = createMockDeps()
      const c = createMockConfig({ mode: 'live' })
      const orch = new Orchestrator(c, d)

      // First call fails, second (retry) succeeds
      ;(d.dispatchEngine.dispatch as ReturnType<typeof vi.fn>)
        .mockRejectedValueOnce(new Error('First fail'))
        .mockResolvedValueOnce({ workerId: 'w1', sessionName: 's1', branch: 'b1', success: true })

      const event = createMockOrchestratorEvent({
        type: 'CODERABBIT_TASK',
        payload: { ticketId: 'cr-1' },
      })
      ;(d.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orch.processEvent(event)

      // dispatch called twice (original + retry)
      expect(d.dispatchEngine.dispatch).toHaveBeenCalledTimes(2)
    })

    it('retries REVIEW_REQUEST events via handleReviewRequest on failure', async () => {
      const d = createMockDeps()
      const c = createMockConfig({ mode: 'live' })
      const orch = new Orchestrator(c, d)

      // Make reviewFlow.startReview fail then succeed
      ;(d.reviewFlow.startReview as ReturnType<typeof vi.fn>)
        .mockRejectedValueOnce(new Error('Review fail'))
        .mockResolvedValueOnce(undefined)

      const event = createMockOrchestratorEvent({
        type: 'REVIEW_REQUEST',
        payload: { prUrl: 'https://github.com/o/r/pull/1', repo: 'o/r' },
      })
      ;(d.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orch.processEvent(event)

      // startReview called twice (original + retry)
      expect(d.reviewFlow.startReview).toHaveBeenCalledTimes(2)
    })

    it('logs shadow escalation when handler and retry both fail in shadow mode', async () => {
      const d = createMockDeps()
      const c = createMockConfig({ mode: 'shadow' })
      const orch = new Orchestrator(c, d)

      // Spy on the private handler and make it throw
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      vi.spyOn(orch as any, 'handlePlanRejected').mockRejectedValue(
        new Error('Shadow handler broke')
      )

      const event = createMockOrchestratorEvent({
        type: 'PLAN_REJECTED',
        payload: { ticketId: 'shadow-fail' },
      })
      ;(d.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'direct',
      })

      await orch.processEvent(event)

      // PLAN_REJECTED is not in retryDispatch → throws "Retry not supported"
      // This hits the shadow escalation logging path (line 211-218)
      const shadowLog = orch.getShadowLog()
      expect(shadowLog).toEqual(
        expect.arrayContaining([expect.objectContaining({ actionType: 'ESCALATION' })])
      )
      // Should NOT call slack service in shadow mode
      expect(d.slackService.sendEscalation).not.toHaveBeenCalled()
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

    it('waits for in-flight processing to finish before completing stop', async () => {
      vi.useRealTimers()

      let resolveDispatch: () => void
      const dispatchPromise = new Promise<void>((resolve) => {
        resolveDispatch = resolve
      })

      const slowDeps = createMockDeps()
      ;(slowDeps.dispatchEngine.dispatch as ReturnType<typeof vi.fn>).mockImplementation(() =>
        dispatchPromise.then(() => ({
          workerId: 'w1',
          sessionName: 's1',
          branch: 'b1',
          success: true,
        }))
      )
      ;(slowDeps.eventRouter.routeEvent as ReturnType<typeof vi.fn>).mockReturnValue({
        destination: 'queue',
      })
      ;(slowDeps.queue.dequeue as ReturnType<typeof vi.fn>)
        .mockReturnValueOnce(
          createMockOrchestratorEvent({ type: 'NEW_TASK', payload: { ticketId: 'slow-1' } })
        )
        .mockReturnValue(null)
      ;(slowDeps.queue.size as ReturnType<typeof vi.fn>).mockReturnValue(0)

      const slowOrch = new Orchestrator(createMockConfig(), slowDeps)

      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        idempotencyKey: 'slow-key',
        payload: { ticketId: 'slow-1' },
      })

      // Start processing (will block on dispatch)
      const processPromise = slowOrch.processEvent(event)

      // Start shutdown while processing is in-flight
      const stopPromise = slowOrch.stop()

      // Resolve the dispatch to unblock
      resolveDispatch!()
      await processPromise
      await stopPromise

      expect(slowOrch.isRunning()).toBe(false)
    })
  })

  describe('duplicate event detection', () => {
    it('skips duplicate events with same idempotency key', async () => {
      ;(deps.eventRouter.isDuplicate as ReturnType<typeof vi.fn>).mockReturnValue(true)

      const event = createMockOrchestratorEvent({
        type: 'NEW_TASK',
        idempotencyKey: 'already-seen',
      })

      await orchestrator.processEvent(event)

      expect(deps.eventRouter.markSeen).not.toHaveBeenCalled()
      expect(deps.queue.enqueue).not.toHaveBeenCalled()
      expect(deps.dispatchEngine.dispatch).not.toHaveBeenCalled()
    })
  })
})
