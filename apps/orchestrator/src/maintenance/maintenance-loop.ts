import { createLogger } from '@pipeline/logger'
import type { MaintenanceCheckResult, MaintenanceIssue } from '../types.js'
import type { PRChecker } from './pr-checker.js'

const logger = createLogger({ service: 'maintenance-loop' })

export interface DispatchEngineLike {
  dispatch: (
    event: Record<string, unknown>,
    ticketId: string
  ) => Promise<{ success: boolean; error?: string }>
}

export interface SlackServiceLike {
  threadReply: (threadTs: string, blocks: unknown[], text: string) => Promise<void>
  sendEscalation: (blocks: unknown[], text: string) => Promise<void>
}

export interface MaintenanceLoopConfig {
  prChecker: PRChecker
  dispatchEngine: DispatchEngineLike
  slackService: SlackServiceLike
  maxCycles: number
}

interface PRState {
  cycleCount: number
  readyNotified: boolean
  issues: MaintenanceIssue[]
  pipelineRunId: string
  cancelled: boolean
}

export class MaintenanceLoop {
  private readonly prChecker: PRChecker
  private readonly dispatchEngine: DispatchEngineLike
  private readonly slackService: SlackServiceLike
  private readonly maxCycles: number
  private readonly prStates = new Map<string, PRState>()

  constructor(config: MaintenanceLoopConfig) {
    this.prChecker = config.prChecker
    this.dispatchEngine = config.dispatchEngine
    this.slackService = config.slackService
    this.maxCycles = config.maxCycles
  }

  async runCycle(prUrl: string, pipelineRunId: string): Promise<void> {
    const state = this.getOrCreateState(prUrl, pipelineRunId)

    if (state.cancelled) {
      logger.info({ prUrl }, 'Maintenance cancelled, skipping cycle')
      return
    }

    logger.info({ prUrl, cycle: state.cycleCount + 1, pipelineRunId }, 'Starting maintenance cycle')

    const checkResult = await this.prChecker.checkPR(prUrl)

    // Check for PR merge/close
    if (await this.isPRMergedOrClosed(checkResult)) {
      logger.info({ prUrl }, 'PR merged or closed, cancelling maintenance')
      state.cancelled = true
      return
    }

    state.issues = checkResult.issues

    // Handle unfixable issues immediately
    const unfixableIssues = checkResult.issues.filter((i) => !i.fixable)
    if (unfixableIssues.length > 0) {
      await this.escalate(prUrl, state, unfixableIssues, 'Unfixable issues detected')
      return
    }

    // Check if all green + approved → ready to merge
    if (
      checkResult.issues.length === 0 &&
      checkResult.isApproved &&
      checkResult.ciStatus === 'passing'
    ) {
      if (!state.readyNotified) {
        state.readyNotified = true
        logger.info({ prUrl }, 'PR is ready to merge')
        await this.slackService.threadReply(pipelineRunId, [], `PR is ready to merge 🚀 ${prUrl}`)
      }
      state.cycleCount++
      return
    }

    // Fix fixable issues
    if (checkResult.issues.length > 0) {
      await this.fixIssues(prUrl, state, checkResult)
    }

    state.cycleCount++

    // After max cycles, escalate remaining issues
    if (state.cycleCount >= this.maxCycles && state.issues.length > 0) {
      await this.escalate(prUrl, state, state.issues, `Max cycles (${this.maxCycles}) reached`)
    }
  }

  async cancelMaintenance(prUrl: string): Promise<void> {
    const state = this.prStates.get(prUrl)
    if (state) {
      state.cancelled = true
      logger.info({ prUrl }, 'Maintenance cancelled')
    }
  }

  getState(prUrl: string): PRState | undefined {
    return this.prStates.get(prUrl)
  }

  private getOrCreateState(prUrl: string, pipelineRunId: string): PRState {
    let state = this.prStates.get(prUrl)
    if (!state) {
      state = {
        cycleCount: 0,
        readyNotified: false,
        issues: [],
        pipelineRunId,
        cancelled: false,
      }
      this.prStates.set(prUrl, state)
    }
    return state
  }

  private async isPRMergedOrClosed(checkResult: MaintenanceCheckResult): Promise<boolean> {
    // The PRChecker returns state info; we detect merged/closed via specific markers
    // For merged/closed PRs, the prChecker will have set specific details
    const details = checkResult as MaintenanceCheckResult & { prState?: string }
    return details.prState === 'merged' || details.prState === 'closed'
  }

  private async fixIssues(
    prUrl: string,
    state: PRState,
    checkResult: MaintenanceCheckResult
  ): Promise<void> {
    const fixableIssues = checkResult.issues.filter((i) => i.fixable)

    for (const issue of fixableIssues) {
      switch (issue.type) {
        case 'conflict':
          await this.handleConflict(prUrl, state)
          break
        case 'ci_failure':
          await this.handleCIFailure(prUrl, state, issue)
          break
        case 'review_comment':
          await this.handleReviewComments(prUrl, state, issue)
          break
      }
    }
  }

  private async handleConflict(prUrl: string, state: PRState): Promise<void> {
    logger.info({ prUrl }, 'Dispatching rebase for conflict resolution')

    const result = await this.dispatchEngine.dispatch(
      { type: 'rebase', prUrl },
      state.pipelineRunId
    )

    if (!result.success) {
      logger.warn({ prUrl, error: result.error }, 'Rebase failed, escalating')
      await this.escalate(
        prUrl,
        state,
        [{ type: 'conflict', fixable: false, details: { rebaseError: result.error } }],
        'Rebase failed — conflict requires manual resolution'
      )
    }
  }

  private async handleCIFailure(
    prUrl: string,
    state: PRState,
    issue: MaintenanceIssue
  ): Promise<void> {
    logger.info({ prUrl }, 'Dispatching ci-checker skill for CI failure')

    await this.dispatchEngine.dispatch(
      {
        type: 'ci-checker',
        prUrl,
        ciLogs: issue.details.statuses,
      },
      state.pipelineRunId
    )
  }

  private async handleReviewComments(
    prUrl: string,
    state: PRState,
    issue: MaintenanceIssue
  ): Promise<void> {
    logger.info(
      { prUrl, commentCount: issue.details.count },
      'Dispatching review comment resolution'
    )

    await this.dispatchEngine.dispatch(
      {
        type: 'resolving-review-comments',
        prUrl,
        comments: issue.details.comments,
        batch: true,
      },
      state.pipelineRunId
    )
  }

  private async escalate(
    prUrl: string,
    state: PRState,
    issues: MaintenanceIssue[],
    reason: string
  ): Promise<void> {
    const summary = issues.map((i) => `- ${i.type}: ${JSON.stringify(i.details)}`).join('\n')
    logger.warn({ prUrl, reason, issueCount: issues.length }, 'Escalating maintenance issues')

    await this.slackService.sendEscalation(
      [],
      `⚠️ Maintenance escalation for ${prUrl}\n\nReason: ${reason}\n\nIssues:\n${summary}`
    )

    state.cancelled = true
  }
}
