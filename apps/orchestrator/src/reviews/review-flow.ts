import { createLogger } from '@pipeline/logger'
import type {
  ReviewFinding,
  ReviewSelectionCallback,
  ReviewState,
  DispatchResult,
  Timer,
} from '../types.js'
import type { SlackMessage } from '../slack/message-builder.js'

const logger = createLogger({ service: 'review-flow' })

const SETTLE_MS = 1_800_000 // 30 min
const SETTLE_MAX_MS = 14_400_000 // 4 hours
const MAX_AUTO_APPROVE_ROUNDS = 2

interface TimerManagerLike {
  createTimer: (
    type: 'settle',
    targetId: string,
    callback: (timer: Timer) => void,
    metadata?: Record<string, unknown>,
  ) => Timer
  resetTimer: (timerId: string) => void
  cancelTimer: (timerId: string) => void
}

interface DispatchEngineLike {
  dispatch: (event: Record<string, unknown>, ticketId: string) => Promise<DispatchResult>
}

interface SlackServiceLike {
  sendReviewFindings: (blocks: SlackMessage['blocks'], text: string) => Promise<{ ts: string }>
  threadReply: (
    threadTs: string,
    blocks: SlackMessage['blocks'],
    text: string,
  ) => Promise<undefined>
}

interface MessageBuilderLike {
  buildReviewFindingsMessage: (input: {
    prUrl: string
    prTitle: string
    prAuthor: string
    repo: string
    findings: ReviewFinding[]
  }) => SlackMessage
}

interface OctokitLike {
  rest: {
    pulls: {
      createReview: (params: {
        owner: string
        repo: string
        pull_number: number
        event: string
        body?: string
        comments?: { path: string; position: number; body: string }[]
      }) => Promise<{ data: { id: number } }>
      listReviewComments: (params: {
        owner: string
        repo: string
        pull_number: number
      }) => Promise<{ data: unknown[] }>
      get: (params: {
        owner: string
        repo: string
        pull_number: number
      }) => Promise<{ data: { mergeable: boolean } }>
    }
    repos: {
      getCombinedStatusForRef: (params: {
        owner: string
        repo: string
        ref: string
      }) => Promise<{ data: { state: string } }>
    }
  }
}

export interface ReviewFlowConfig {
  timerManager: TimerManagerLike
  dispatchEngine: DispatchEngineLike
  slackService: SlackServiceLike
  messageBuilder: MessageBuilderLike
  octokit: OctokitLike
}

interface ReviewTracker {
  prUrl: string
  repo: string
  state: ReviewState
  round: number
  findings: ReviewFinding[]
  slackThreadTs?: string
  settleStartedAt: number
}

function parsePrUrl(prUrl: string): { owner: string; repo: string; pull_number: number } {
  const match = prUrl.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/)
  if (!match) throw new Error(`Invalid PR URL: ${prUrl}`)
  return { owner: match[1]!, repo: match[2]!, pull_number: Number(match[3]) }
}

export class ReviewFlow {
  private config: ReviewFlowConfig
  private reviews = new Map<string, ReviewTracker>()

  constructor(config: ReviewFlowConfig) {
    this.config = config
  }

  async startReview(prUrl: string, repo: string): Promise<void> {
    logger.info({ prUrl, repo }, 'Starting review settle phase')

    const tracker: ReviewTracker = {
      prUrl,
      repo,
      state: 'SETTLE_WAIT',
      round: 1,
      findings: [],
      settleStartedAt: Date.now(),
    }
    this.reviews.set(prUrl, tracker)

    this.config.timerManager.createTimer('settle', prUrl, () => {
      this.handleSettleExpiry(prUrl)
    })
  }

  async handleSettleExpiry(prUrl: string): Promise<void> {
    const tracker = this.reviews.get(prUrl)
    if (!tracker) return

    tracker.state = 'REVIEWING'
    logger.info({ prUrl }, 'Settle timer expired, dispatching review')

    const { repo } = parsePrUrl(prUrl)

    const result = await this.config.dispatchEngine.dispatch(
      {
        type: 'REVIEW_REQUEST',
        source: 'github',
        payload: {
          prUrl,
          repo,
          skill: 'reviewing-external-prs',
        },
      },
      `review-${repo}-${prUrl}`,
    )

    logger.info({ prUrl, workerId: result.workerId }, 'Review skill dispatched')
  }

  async handleNewCommit(prUrl: string): Promise<void> {
    const tracker = this.reviews.get(prUrl)
    if (!tracker) return

    const elapsed = Date.now() - tracker.settleStartedAt
    if (elapsed >= SETTLE_MAX_MS) {
      logger.info({ prUrl }, 'Settle timer capped at 4 hours, not resetting')
      return
    }

    logger.info({ prUrl }, 'New commit detected, resetting settle timer')
    const timerId = `${prUrl}:settle`
    this.config.timerManager.resetTimer(timerId)
  }

  async cancelReview(prUrl: string): Promise<void> {
    const tracker = this.reviews.get(prUrl)
    if (!tracker) return

    logger.info({ prUrl }, 'PR unassigned, cancelling review')
    tracker.state = 'DONE'

    const timerId = `${prUrl}:settle`
    this.config.timerManager.cancelTimer(timerId)
    this.reviews.delete(prUrl)
  }

  async handleFindingsReady(prUrl: string, findings: ReviewFinding[]): Promise<void> {
    const tracker = this.reviews.get(prUrl)
    if (!tracker) return

    tracker.findings = findings
    tracker.state = 'FINDINGS_READY'

    logger.info({ prUrl, findingCount: findings.length }, 'Review findings ready')

    const { repo } = parsePrUrl(prUrl)

    const message = this.config.messageBuilder.buildReviewFindingsMessage({
      prUrl,
      prTitle: `PR for ${repo}`,
      prAuthor: 'author',
      repo,
      findings,
    })

    const { ts } = await this.config.slackService.sendReviewFindings(message.blocks, message.text)
    tracker.slackThreadTs = ts
    tracker.state = 'AWAITING_SELECTION'
  }

  async handleCommentSelection(callback: ReviewSelectionCallback): Promise<void> {
    const tracker = this.reviews.get(callback.prUrl)
    if (!tracker) return

    tracker.state = 'POSTING_REVIEW'
    const { owner, repo, pull_number } = parsePrUrl(callback.prUrl)

    const selectedFindings = tracker.findings.filter((f) =>
      callback.selectedIndices.includes(f.index),
    )

    const comments = selectedFindings.map((f) => ({
      path: f.file,
      position: f.line,
      body: f.body,
    }))

    await this.config.octokit.rest.pulls.createReview({
      owner,
      repo,
      pull_number,
      event: callback.eventType,
      comments,
    })

    logger.info(
      { prUrl: callback.prUrl, eventType: callback.eventType, commentCount: comments.length },
      'Review posted to GitHub',
    )

    tracker.state = 'DONE'
  }

  async handleReAssignment(prUrl: string): Promise<void> {
    const tracker = this.reviews.get(prUrl)
    if (!tracker) return

    tracker.round++
    tracker.state = 'RE_REVIEW_WAIT'

    logger.info({ prUrl, round: tracker.round }, 'PR re-assigned for review')

    const { owner, repo, pull_number } = parsePrUrl(prUrl)

    if (tracker.round >= MAX_AUTO_APPROVE_ROUNDS + 1) {
      // Check for auto-approve conditions
      const [commentsResult, statusResult] = await Promise.all([
        this.config.octokit.rest.pulls.listReviewComments({ owner, repo, pull_number }),
        this.config.octokit.rest.repos.getCombinedStatusForRef({ owner, repo, ref: 'HEAD' }),
      ])

      const unresolvedCount = commentsResult.data.length
      const ciGreen = statusResult.data.state === 'success'

      if (unresolvedCount === 0 && ciGreen) {
        logger.info({ prUrl, round: tracker.round }, 'Auto-approving: all resolved + CI green')
        await this.config.octokit.rest.pulls.createReview({
          owner,
          repo,
          pull_number,
          event: 'APPROVE',
          body: 'LGTM!',
        })
        tracker.state = 'DONE'
        return
      }

      logger.info(
        { prUrl, round: tracker.round, unresolvedCount, ciGreen },
        'Escalating: unresolved threads remain after max rounds',
      )
      tracker.state = 'ESCALATED'
      return
    }

    // Not at max rounds yet — dispatch resolving-comments
    await this.config.dispatchEngine.dispatch(
      {
        type: 'RE_REVIEW',
        source: 'github',
        payload: { prUrl, repo, skill: 'resolving-comments' },
      },
      `re-review-${prUrl}`,
    )
  }

  getReviewState(prUrl: string): ReviewTracker | undefined {
    return this.reviews.get(prUrl)
  }
}
