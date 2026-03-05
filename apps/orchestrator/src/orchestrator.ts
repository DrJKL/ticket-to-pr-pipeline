import { createLogger } from '@pipeline/logger'
import type { OrchestratorConfig, OrchestratorEvent, ShadowLogEntry } from './types.js'
import type { EventRouter, RawEvent } from './events/index.js'
import type { PriorityQueue } from './queue/index.js'
import type { PipelineStateMachine } from './state/index.js'
import type { TimerManager } from './timers/index.js'
import type { DispatchEngine } from './dispatch/index.js'
import type { VerificationEngine } from './verification/index.js'
import type { SlackService } from './slack/index.js'
import type { SagaCoordinator } from './resilience/index.js'
import type { MaintenanceLoop } from './maintenance/index.js'
import type { ReviewFlow } from './reviews/index.js'

const logger = createLogger({ service: 'orchestrator' })

export interface OrchestratorDeps {
  eventRouter: EventRouter
  queue: PriorityQueue
  stateMachine: PipelineStateMachine
  timerManager: TimerManager
  dispatchEngine: DispatchEngine
  verificationEngine: VerificationEngine
  slackService: SlackService
  checkpointManager: {
    createCheckpoint: (...args: unknown[]) => Promise<unknown>
    getLastCheckpoint: (runId: string) => Promise<unknown>
    isCompleted: (key: string) => Promise<boolean>
  }
  sagaCoordinator: SagaCoordinator
  maintenanceLoop: MaintenanceLoop
  reviewFlow: ReviewFlow
  githubPoller: { poll: () => Promise<RawEvent[]> }
  notionPoller: { poll: () => Promise<RawEvent[]> }
  pool?: { query: (...args: unknown[]) => Promise<{ rows: unknown[] }> }
  slackWebhookHandler?: (event: OrchestratorEvent) => void
}

export class Orchestrator {
  private config: OrchestratorConfig
  private deps: OrchestratorDeps
  private shadowLog: ShadowLogEntry[] = []
  private running = true
  private processing = false
  private githubPollInterval?: ReturnType<typeof setInterval>
  private notionPollInterval?: ReturnType<typeof setInterval>

  constructor(config: OrchestratorConfig, deps: OrchestratorDeps) {
    this.config = config
    this.deps = deps
  }

  async start(): Promise<void> {
    this.running = true
    logger.info({ mode: this.config.mode }, 'Orchestrator starting')

    // Start GitHub poller
    this.githubPollInterval = setInterval(async () => {
      if (!this.running) return
      try {
        const events = await this.deps.githubPoller.poll()
        for (const raw of events) {
          const event = this.deps.eventRouter.classifyEvent(raw)
          if (event) await this.processEvent(event)
        }
      } catch (err) {
        logger.error({ err }, 'GitHub poll error')
      }
    }, this.config.githubPollIntervalMs)

    // Start Notion poller
    this.notionPollInterval = setInterval(async () => {
      if (!this.running) return
      try {
        const events = await this.deps.notionPoller.poll()
        for (const raw of events) {
          const event = this.deps.eventRouter.classifyEvent(raw)
          if (event) await this.processEvent(event)
        }
      } catch (err) {
        logger.error({ err }, 'Notion poll error')
      }
    }, this.config.notionPollIntervalMs)

    // Register Slack webhook handler
    if (this.deps.slackWebhookHandler) {
      this.deps.slackWebhookHandler = (event: OrchestratorEvent) => {
        void this.processEvent(event)
      }
    }
    this.slackWebhookRegistered = true

    // Recover in-flight pipelines from DB
    await this.recoverInFlightPipelines()

    logger.info({}, 'Orchestrator started')
  }

  private slackWebhookRegistered = false

  isSlackWebhookRegistered(): boolean {
    return this.slackWebhookRegistered
  }

  async stop(): Promise<void> {
    logger.info({}, 'Orchestrator shutting down')
    this.running = false

    if (this.githubPollInterval) {
      clearInterval(this.githubPollInterval)
      this.githubPollInterval = undefined
    }
    if (this.notionPollInterval) {
      clearInterval(this.notionPollInterval)
      this.notionPollInterval = undefined
    }

    // Wait for current processing to finish
    while (this.processing) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }

    logger.info({}, 'Orchestrator stopped')
  }

  async processEvent(event: OrchestratorEvent): Promise<void> {
    if (!this.running) {
      logger.info({ eventId: event.id }, 'Not accepting events during shutdown')
      return
    }

    // Check for duplicates
    if (this.deps.eventRouter.isDuplicate(event.idempotencyKey)) {
      logger.info({ eventId: event.id }, 'Duplicate event, skipping')
      return
    }

    this.deps.eventRouter.markSeen(event.idempotencyKey)

    const route = this.deps.eventRouter.routeEvent(event)

    if (route.destination === 'direct') {
      await this.dispatchEvent(event)
    } else {
      this.deps.queue.enqueue(event)
      await this.processNextFromQueue()
    }
  }

  async processNextFromQueue(): Promise<void> {
    if (this.processing) return

    this.processing = true
    try {
      const event = this.deps.queue.dequeue()
      if (!event) {
        return
      }
      await this.dispatchEvent(event)
    } finally {
      this.processing = false
    }

    // Continue processing if queue has more
    if (this.deps.queue.size() > 0) {
      await this.processNextFromQueue()
    }
  }

  private async dispatchEvent(event: OrchestratorEvent): Promise<void> {
    const isShadow = this.config.mode === 'shadow'

    try {
      switch (event.type) {
        case 'NEW_TASK':
        case 'CODERABBIT_TASK':
          await this.handleNewTask(event, isShadow)
          break
        case 'REVIEW_REQUEST':
          await this.handleReviewRequest(event, isShadow)
          break
        case 'RE_REVIEW':
          await this.handleReReview(event, isShadow)
          break
        case 'PLAN_APPROVED':
          await this.handlePlanApproved(event, isShadow)
          break
        case 'PLAN_REJECTED':
          await this.handlePlanRejected(event, isShadow)
          break
        case 'REVIEW_COMMENTS_SELECTED':
          await this.handleReviewCommentsSelected(event, isShadow)
          break
        case 'ESCALATION_RESPONSE':
          await this.handleEscalationResponse(event, isShadow)
          break
      }
    } catch (err) {
      logger.error({ eventId: event.id, err }, 'Error dispatching event')

      // Retry once
      try {
        await this.retryDispatch(event, isShadow)
      } catch (retryErr) {
        logger.error({ eventId: event.id, retryErr }, 'Retry failed, escalating')
        if (!isShadow) {
          await this.deps.slackService.sendEscalation(
            [],
            `⚠️ Pipeline error: ${event.type} for ${event.id} failed after retry`
          )
        } else {
          this.logShadowAction({
            actionType: 'ESCALATION',
            target: event.id,
            parameters: { error: retryErr instanceof Error ? retryErr.message : String(retryErr) },
            decisionContext: { eventType: event.type },
            createdAt: new Date(),
          })
        }
      }
    }
  }

  private async retryDispatch(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    switch (event.type) {
      case 'NEW_TASK':
      case 'CODERABBIT_TASK':
        await this.handleNewTask(event, isShadow)
        break
      case 'REVIEW_REQUEST':
        await this.handleReviewRequest(event, isShadow)
        break
      default:
        throw new Error(`Retry not supported for ${event.type}`)
    }
  }

  private async handleNewTask(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    const ticketId =
      (event.payload.ticketId as string) ?? (event.payload.notionPageId as string) ?? event.id

    if (isShadow) {
      this.logShadowAction({
        actionType: 'DISPATCH_INTAKE',
        target: ticketId,
        parameters: { eventType: event.type, source: event.source },
        decisionContext: { priority: event.priority, workflow: 'ticket' },
        createdAt: new Date(),
      })
      return
    }

    // Dispatch ticket-intake skill
    await this.deps.dispatchEngine.dispatch(event, ticketId)

    // Create checkpoint
    await this.deps.checkpointManager.createCheckpoint(
      ticketId,
      'INTAKE',
      'started',
      `intake:${ticketId}`
    )
  }

  private async handleReviewRequest(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    const prUrl = (event.payload.prUrl as string) ?? (event.payload.url as string) ?? ''
    const repo = (event.payload.repo as string) ?? ''

    if (isShadow) {
      this.logShadowAction({
        actionType: 'START_REVIEW',
        target: prUrl,
        parameters: { repo, eventType: event.type },
        decisionContext: { priority: event.priority, workflow: 'review' },
        createdAt: new Date(),
      })
      this.logShadowAction({
        actionType: 'CREATE_SETTLE_TIMER',
        target: prUrl,
        parameters: { durationMs: this.config.settleTimerMs },
        decisionContext: { workflow: 'review' },
        createdAt: new Date(),
      })
      return
    }

    await this.deps.reviewFlow.startReview(prUrl, repo)
  }

  private async handleReReview(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    const prUrl = (event.payload.prUrl as string) ?? ''

    if (isShadow) {
      this.logShadowAction({
        actionType: 'RE_REVIEW',
        target: prUrl,
        parameters: { eventType: event.type },
        decisionContext: { workflow: 'review' },
        createdAt: new Date(),
      })
      return
    }

    await this.deps.reviewFlow.handleReAssignment(prUrl)
  }

  private async handlePlanApproved(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    const ticketId = (event.payload.ticketId as string) ?? ''

    if (isShadow) {
      this.logShadowAction({
        actionType: 'DISPATCH_IMPLEMENTATION',
        target: ticketId,
        parameters: { approved: true },
        decisionContext: { workflow: 'ticket' },
        createdAt: new Date(),
      })
      return
    }

    // Transition state and dispatch implementation
    this.deps.stateMachine.transition('pipeline', 'AWAITING_APPROVAL', 'IMPLEMENTATION', {
      trigger: 'plan_approved',
    })
    await this.deps.dispatchEngine.dispatch(event, ticketId)
  }

  private async handlePlanRejected(event: OrchestratorEvent, isShadow: boolean): Promise<void> {
    const ticketId = (event.payload.ticketId as string) ?? ''

    if (isShadow) {
      this.logShadowAction({
        actionType: 'PLAN_REJECTED',
        target: ticketId,
        parameters: { approved: false },
        decisionContext: { workflow: 'ticket' },
        createdAt: new Date(),
      })
      return
    }

    this.deps.stateMachine.transition('pipeline', 'AWAITING_APPROVAL', 'PLANNING', {
      trigger: 'plan_rejected',
    })
  }

  private async handleReviewCommentsSelected(
    event: OrchestratorEvent,
    isShadow: boolean
  ): Promise<void> {
    const prUrl = (event.payload.prUrl as string) ?? ''

    if (isShadow) {
      this.logShadowAction({
        actionType: 'POST_REVIEW',
        target: prUrl,
        parameters: { selectedIndices: event.payload.selectedIndices },
        decisionContext: { workflow: 'review' },
        createdAt: new Date(),
      })
      return
    }

    await this.deps.reviewFlow.handleCommentSelection(
      event.payload as {
        prUrl: string
        selectedIndices: number[]
        eventType: 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES'
        userId: string
      }
    )
  }

  private async handleEscalationResponse(
    event: OrchestratorEvent,
    isShadow: boolean
  ): Promise<void> {
    if (isShadow) {
      this.logShadowAction({
        actionType: 'ESCALATION_RESPONSE',
        target: event.id,
        parameters: event.payload,
        decisionContext: { workflow: 'escalation' },
        createdAt: new Date(),
      })
      return
    }

    logger.info({ eventId: event.id }, 'Escalation response received')
  }

  private async recoverInFlightPipelines(): Promise<void> {
    if (!this.deps.pool) return

    try {
      const result = await this.deps.pool.query(
        'SELECT * FROM pipeline_runs WHERE state NOT IN ($1, $2, $3)',
        ['DONE', 'ESCALATED', 'FAILED']
      )

      for (const row of result.rows) {
        const run = row as { id: string; ticket_id: string; state: string }
        logger.info({ runId: run.id, state: run.state }, 'Recovering in-flight pipeline')

        // Re-create timers for in-flight reviews and maintenance
        if (run.state === 'MAINTENANCE') {
          this.deps.timerManager.createTimer('maintenance', run.id, () => {
            /* recovery callback */
          })
        }
      }
    } catch (err) {
      logger.error({ err }, 'Failed to recover in-flight pipelines')
    }
  }

  private logShadowAction(entry: ShadowLogEntry): void {
    this.shadowLog.push(entry)
  }

  getShadowLog(): ShadowLogEntry[] {
    return [...this.shadowLog]
  }

  getShadowLogByTimeRange(start: Date, end: Date): ShadowLogEntry[] {
    return this.shadowLog.filter((e) => e.createdAt >= start && e.createdAt <= end)
  }

  isRunning(): boolean {
    return this.running
  }
}
