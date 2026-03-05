import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Orchestrator } from '../../src/orchestrator.js'
import type { OrchestratorDeps } from '../../src/orchestrator.js'
import type { OrchestratorConfig } from '../../src/types.js'
import {
  allGoldenEvents,
  newTaskFlow,
  coderabbitTriageFlow,
  reviewRequestFlow,
  reReviewFlow,
  planApprovalFlow,
  planRejectionFlow,
  duplicateEventSequence,
  priorityBurstSequence,
  escalationFlow,
  reviewCommentsFlow,
} from './fixtures/golden-events.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createShadowConfig(): OrchestratorConfig {
  return {
    mode: 'shadow',
    githubPollIntervalMs: 60_000,
    notionPollIntervalMs: 60_000,
    settleTimerMs: 1_800_000,
    settleTimerMaxMs: 14_400_000,
    maintenanceIntervalMs: 1_200_000,
    maxMaintenanceCycles: 3,
    maxRetries: 3,
    slackChannelId: 'C-SHADOW',
    githubUser: 'shadow-user',
    notionDatabaseId: 'shadow-db',
  }
}

function createShadowDeps(): OrchestratorDeps {
  return {
    eventRouter: {
      classifyEvent: vi.fn().mockReturnValue(null),
      routeEvent: vi.fn().mockReturnValue({ destination: 'direct' }),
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
  }
}

describe('CI Regression — Golden Event Fixtures', () => {
  let orchestrator: Orchestrator
  let config: OrchestratorConfig
  let deps: OrchestratorDeps

  beforeEach(() => {
    config = createShadowConfig()
    deps = createShadowDeps()
    orchestrator = new Orchestrator(config, deps)
  })

  describe('individual event type handling', () => {
    it('NEW_TASK → DISPATCH_INTAKE', async () => {
      for (const event of newTaskFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_INTAKE')
      expect(log[0].target).toBe('TICKET-001')
      expect(log[0].parameters).toEqual(
        expect.objectContaining({ eventType: 'NEW_TASK', source: 'notion' })
      )
      expect(log[0].decisionContext).toEqual(
        expect.objectContaining({ workflow: 'ticket', priority: 3 })
      )
    })

    it('CODERABBIT_TASK → DISPATCH_INTAKE', async () => {
      for (const event of coderabbitTriageFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_INTAKE')
      expect(log[0].target).toBe('CR-001')
      expect(log[0].parameters).toEqual(
        expect.objectContaining({ eventType: 'CODERABBIT_TASK', source: 'github' })
      )
    })

    it('REVIEW_REQUEST → START_REVIEW + CREATE_SETTLE_TIMER', async () => {
      for (const event of reviewRequestFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(2)

      expect(log[0].actionType).toBe('START_REVIEW')
      expect(log[0].target).toBe('https://github.com/org/repo/pull/100')
      expect(log[0].parameters).toEqual(expect.objectContaining({ repo: 'org/repo' }))

      expect(log[1].actionType).toBe('CREATE_SETTLE_TIMER')
      expect(log[1].target).toBe('https://github.com/org/repo/pull/100')
      expect(log[1].parameters.durationMs).toBe(1_800_000)
    })

    it('RE_REVIEW → RE_REVIEW', async () => {
      for (const event of reReviewFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('RE_REVIEW')
      expect(log[0].target).toBe('https://github.com/org/repo/pull/100')
    })

    it('PLAN_APPROVED → DISPATCH_IMPLEMENTATION', async () => {
      for (const event of planApprovalFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_IMPLEMENTATION')
      expect(log[0].target).toBe('TICKET-001')
      expect(log[0].parameters).toEqual(expect.objectContaining({ approved: true }))
    })

    it('PLAN_REJECTED → PLAN_REJECTED', async () => {
      for (const event of planRejectionFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('PLAN_REJECTED')
      expect(log[0].target).toBe('TICKET-002')
      expect(log[0].parameters).toEqual(expect.objectContaining({ approved: false }))
    })

    it('ESCALATION_RESPONSE → ESCALATION_RESPONSE', async () => {
      for (const event of escalationFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('ESCALATION_RESPONSE')
      expect(log[0].parameters).toEqual(
        expect.objectContaining({ action: 'retry', ticketId: 'TICKET-ESC' })
      )
      expect(log[0].decisionContext).toEqual(expect.objectContaining({ workflow: 'escalation' }))
    })

    it('REVIEW_COMMENTS_SELECTED → POST_REVIEW', async () => {
      for (const event of reviewCommentsFlow) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('POST_REVIEW')
      expect(log[0].target).toBe('https://github.com/org/repo/pull/300')
      expect(log[0].parameters).toEqual(expect.objectContaining({ selectedIndices: [0, 2, 3] }))
    })
  })

  describe('idempotency', () => {
    it('duplicate events are skipped (same idempotencyKey)', async () => {
      const isDuplicate = deps.eventRouter.isDuplicate as ReturnType<typeof vi.fn>
      // First call: not a duplicate. Second call: duplicate.
      isDuplicate.mockReturnValueOnce(false).mockReturnValueOnce(true)

      for (const event of duplicateEventSequence) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()
      expect(log).toHaveLength(1)
      expect(log[0].actionType).toBe('DISPATCH_INTAKE')
      expect(log[0].target).toBe('TICKET-DUP')

      expect(deps.eventRouter.markSeen).toHaveBeenCalledTimes(1)
    })
  })

  describe('priority ordering', () => {
    it('mixed priority burst produces correct shadow log entries for all types', async () => {
      for (const event of priorityBurstSequence) {
        await orchestrator.processEvent(event)
      }

      const log = orchestrator.getShadowLog()

      // NEW_TASK (priority 3) → DISPATCH_INTAKE
      const intakeEntries = log.filter((e) => e.actionType === 'DISPATCH_INTAKE')
      expect(intakeEntries).toHaveLength(1)
      expect(intakeEntries[0].target).toBe('TICKET-LOW')

      // REVIEW_REQUEST (priority 1) → START_REVIEW + CREATE_SETTLE_TIMER
      const reviewEntries = log.filter((e) => e.actionType === 'START_REVIEW')
      expect(reviewEntries).toHaveLength(1)
      expect(reviewEntries[0].target).toBe('https://github.com/org/repo/pull/200')

      const timerEntries = log.filter((e) => e.actionType === 'CREATE_SETTLE_TIMER')
      expect(timerEntries).toHaveLength(1)

      // PLAN_APPROVED (priority 2) → DISPATCH_IMPLEMENTATION
      const implEntries = log.filter((e) => e.actionType === 'DISPATCH_IMPLEMENTATION')
      expect(implEntries).toHaveLength(1)
      expect(implEntries[0].target).toBe('TICKET-MED')
    })
  })

  describe('full regression — all golden fixtures', () => {
    it('all golden event sequences produce expected shadow log entries', async () => {
      const fixtures = allGoldenEvents

      for (const events of Object.values(fixtures)) {
        for (const event of events) {
          await orchestrator.processEvent(event)
        }
      }

      const log = orchestrator.getShadowLog()

      // Count expected entries per fixture:
      // newTaskFlow:           1 DISPATCH_INTAKE
      // coderabbitTriageFlow:  1 DISPATCH_INTAKE
      // reviewRequestFlow:     1 START_REVIEW + 1 CREATE_SETTLE_TIMER
      // reReviewFlow:          1 RE_REVIEW
      // planApprovalFlow:      1 DISPATCH_IMPLEMENTATION
      // planRejectionFlow:     1 PLAN_REJECTED
      // duplicateEventSequence: 2 DISPATCH_INTAKE (isDuplicate returns false by default)
      // priorityBurstSequence: 1 DISPATCH_INTAKE + 1 START_REVIEW + 1 CREATE_SETTLE_TIMER + 1 DISPATCH_IMPLEMENTATION
      // escalationFlow:        1 ESCALATION_RESPONSE
      // reviewCommentsFlow:    1 POST_REVIEW
      // Total: 15
      expect(log).toHaveLength(15)

      // Verify every action type appears at least once
      const actionTypes = new Set(log.map((e) => e.actionType))
      expect(actionTypes).toContain('DISPATCH_INTAKE')
      expect(actionTypes).toContain('START_REVIEW')
      expect(actionTypes).toContain('CREATE_SETTLE_TIMER')
      expect(actionTypes).toContain('RE_REVIEW')
      expect(actionTypes).toContain('DISPATCH_IMPLEMENTATION')
      expect(actionTypes).toContain('PLAN_REJECTED')
      expect(actionTypes).toContain('ESCALATION_RESPONSE')
      expect(actionTypes).toContain('POST_REVIEW')
    })

    it('all shadow log entries have timestamps', async () => {
      for (const events of Object.values(allGoldenEvents)) {
        for (const event of events) {
          await orchestrator.processEvent(event)
        }
      }

      const log = orchestrator.getShadowLog()
      for (const entry of log) {
        expect(entry.createdAt).toBeInstanceOf(Date)
      }
    })

    it('all shadow log entries have non-empty actionType', async () => {
      for (const events of Object.values(allGoldenEvents)) {
        for (const event of events) {
          await orchestrator.processEvent(event)
        }
      }

      const log = orchestrator.getShadowLog()
      for (const entry of log) {
        expect(entry.actionType).toBeTruthy()
      }
    })
  })

  describe('no side effects in shadow mode', () => {
    it('no dispatch, Slack, or review calls made', async () => {
      for (const events of Object.values(allGoldenEvents)) {
        for (const event of events) {
          await orchestrator.processEvent(event)
        }
      }

      expect(deps.dispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(deps.dispatchEngine.dispatchSkill).not.toHaveBeenCalled()
      expect(deps.slackService.sendPlanApproval).not.toHaveBeenCalled()
      expect(deps.slackService.sendReviewFindings).not.toHaveBeenCalled()
      expect(deps.slackService.sendEscalation).not.toHaveBeenCalled()
      expect(deps.reviewFlow.startReview).not.toHaveBeenCalled()
      expect(deps.reviewFlow.handleCommentSelection).not.toHaveBeenCalled()
    })
  })

  describe('determinism', () => {
    it('same golden events → same shadow log across two runs', async () => {
      const allEvents = Object.values(allGoldenEvents).flat()

      // Run 1
      const deps1 = createShadowDeps()
      const orch1 = new Orchestrator(config, deps1)
      for (const event of allEvents) {
        await orch1.processEvent(event)
      }

      // Run 2
      const deps2 = createShadowDeps()
      const orch2 = new Orchestrator(config, deps2)
      for (const event of allEvents) {
        await orch2.processEvent(event)
      }

      const log1 = orch1.getShadowLog()
      const log2 = orch2.getShadowLog()

      expect(log1.length).toBe(log2.length)

      for (let i = 0; i < log1.length; i++) {
        expect(log1[i].actionType).toBe(log2[i].actionType)
        expect(log1[i].target).toBe(log2[i].target)
        expect(log1[i].parameters).toEqual(log2[i].parameters)
        expect(log1[i].decisionContext).toEqual(log2[i].decisionContext)
      }
    })
  })
})
