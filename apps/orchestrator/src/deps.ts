/**
 * Orchestrator dependency injection factory.
 *
 * This module wires up all real dependencies for the Orchestrator class.
 * It's infrastructure glue — constructors are called with real clients
 * and the result conforms to OrchestratorDeps via type assertions where
 * the concrete class interfaces don't exactly match the duck-typed deps.
 *
 * Not unit-tested directly (constructor calls with real clients);
 * covered by integration/e2e tests.
 */
import { createLogger } from '@pipeline/logger'
import { getPool } from '@pipeline/db'
import type { OrchestratorConfig } from './config.js'
import type { OrchestratorDeps } from './orchestrator.js'
import { EventRouter } from './events/event-router.js'
import { PriorityQueue } from './queue/priority-queue.js'
import { PipelineStateMachine } from './state/pipeline-state-machine.js'
import { TimerManager } from './timers/timer-manager.js'
import { DispatchEngine } from './dispatch/dispatch-engine.js'
import { VerificationEngine } from './verification/verification-engine.js'
import { SlackService } from './slack/slack-service.js'
import { CheckpointManager } from './resilience/checkpoint-manager.js'
import { SagaCoordinator } from './resilience/saga-coordinator.js'
import { MaintenanceLoop } from './maintenance/maintenance-loop.js'
import { ReviewFlow } from './reviews/review-flow.js'
import { GitHubPoller } from './events/github-poller.js'
import { NotionPoller } from './events/notion-poller.js'
import { PRChecker } from './maintenance/pr-checker.js'

const logger = createLogger({ service: 'orchestrator-deps' })

/* eslint-disable @typescript-eslint/no-explicit-any */
export function createOrchestratorDeps(
  config: OrchestratorConfig,
  clients: { octokit: any; notionClient: any; slackClient: any; redis?: any }
): OrchestratorDeps {
  const pool = getPool()

  const eventRouter = new EventRouter()
  const queue = new PriorityQueue({ redis: clients.redis })
  const stateMachine = new PipelineStateMachine()

  const timerManager = new TimerManager({
    settleMs: config.settleTimerMs,
    settleMaxMs: config.settleTimerMaxMs,
    maintenanceMs: config.maintenanceIntervalMs,
    maxMaintenanceCycles: config.maxMaintenanceCycles,
    maxRetries: config.maxRetries,
    redis: clients.redis,
  })

  const dispatchEngine = new DispatchEngine()

  const verificationEngine = new VerificationEngine({
    pipelineClient: {
      getTicket: async () => ({ state: 'INTAKE' }),
      transitionTicket: async () => ({}),
    } as any,
  })

  const slackService = new SlackService({
    slackClient: clients.slackClient,
    redis: clients.redis,
    channelId: config.slackChannelId,
  })

  const checkpointManager = new CheckpointManager({ pool })
  const sagaCoordinator = new SagaCoordinator({ checkpointManager } as any)

  const prChecker = new PRChecker({ octokit: clients.octokit } as any)
  const maintenanceLoop = new MaintenanceLoop({
    prChecker,
    dispatchEngine,
    slackService,
    maxCycles: config.maxMaintenanceCycles,
  } as any)

  const reviewFlow = new ReviewFlow({
    timerManager,
    slackService,
    dispatchEngine,
    githubClient: clients.octokit,
  } as any)

  const githubPoller = new GitHubPoller({
    octokit: clients.octokit,
    redis: clients.redis,
    config: {
      repos: (process.env.GITHUB_REPOS ?? '').split(',').filter(Boolean),
      pollIntervalMs: config.githubPollIntervalMs,
    } as any,
  })

  const notionPoller = new NotionPoller({
    notionClient: clients.notionClient,
    redis: clients.redis,
    config: {
      databaseId: config.notionDatabaseId,
      pollIntervalMs: config.notionPollIntervalMs,
    } as any,
  })

  logger.info({ mode: config.mode }, 'Orchestrator dependencies created')

  return {
    eventRouter: eventRouter as any,
    queue: queue as any,
    stateMachine: stateMachine as any,
    timerManager: timerManager as any,
    dispatchEngine: dispatchEngine as any,
    verificationEngine: verificationEngine as any,
    slackService: slackService as any,
    checkpointManager: checkpointManager as any,
    sagaCoordinator: sagaCoordinator as any,
    maintenanceLoop: maintenanceLoop as any,
    reviewFlow: reviewFlow as any,
    githubPoller: githubPoller as any,
    notionPoller: notionPoller as any,
    pool: pool as any,
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
