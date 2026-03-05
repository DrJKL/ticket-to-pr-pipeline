import { createLogger } from '@pipeline/logger'
import type { MaintenanceCheckResult, MaintenanceIssue } from '../types.js'

const logger = createLogger({ service: 'pr-checker' })

export interface OctokitLike {
  rest: {
    pulls: {
      get: (args: { owner: string; repo: string; pull_number: number }) => Promise<{
        data: {
          mergeable_state?: string
          mergeable?: boolean
          head: { sha: string }
          state: string
          merged: boolean
        }
      }>
      listReviewComments: (args: { owner: string; repo: string; pull_number: number }) => Promise<{
        data: Array<{
          id: number
          body: string
          path: string
          line: number | null
          in_reply_to_id?: number
        }>
      }>
    }
    repos: {
      getCombinedStatusForRef: (args: { owner: string; repo: string; ref: string }) => Promise<{
        data: {
          state: string
          statuses: Array<{ state: string; context: string; target_url: string | null }>
        }
      }>
    }
  }
}

export interface PRCheckerConfig {
  octokit: OctokitLike
}

export function parsePRUrl(prUrl: string): { owner: string; repo: string; number: number } {
  const match = prUrl.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/)
  if (!match) {
    throw new Error(`Invalid PR URL: ${prUrl}`)
  }
  return { owner: match[1]!, repo: match[2]!, number: Number(match[3]) }
}

export class PRChecker {
  private readonly octokit: OctokitLike

  constructor(config: PRCheckerConfig) {
    this.octokit = config.octokit
  }

  async checkPR(prUrl: string): Promise<MaintenanceCheckResult> {
    const { owner, repo, number: pullNumber } = parsePRUrl(prUrl)
    logger.info({ prUrl, owner, repo, pullNumber }, 'Checking PR status')

    const [prData, statusData, commentsData] = await Promise.all([
      this.octokit.rest.pulls.get({ owner, repo, pull_number: pullNumber }),
      this.getPRStatus(owner, repo, prUrl),
      this.octokit.rest.pulls.listReviewComments({ owner, repo, pull_number: pullNumber }),
    ])

    const pr = prData.data
    const hasConflicts = pr.mergeable_state === 'dirty' || pr.mergeable === false
    const ciStatus = this.mapCIStatus(statusData.state)
    const unresolvedComments = this.countUnresolvedComments(commentsData.data)
    const isApproved = pr.mergeable_state === 'clean'

    const issues: MaintenanceIssue[] = []

    if (hasConflicts) {
      issues.push({
        type: 'conflict',
        fixable: true,
        details: { mergeable_state: pr.mergeable_state },
      })
    }

    if (ciStatus === 'failing') {
      issues.push({
        type: 'ci_failure',
        fixable: true,
        details: {
          statuses: statusData.statuses
            .filter((s: { state: string }) => s.state === 'failure')
            .map((s: { context: string; target_url: string | null }) => ({
              context: s.context,
              target_url: s.target_url,
            })),
        },
      })
    }

    if (unresolvedComments > 0) {
      issues.push({
        type: 'review_comment',
        fixable: true,
        details: {
          count: unresolvedComments,
          comments: commentsData.data
            .filter((c) => !c.in_reply_to_id)
            .map((c) => ({ id: c.id, body: c.body, path: c.path })),
        },
      })
    }

    const result: MaintenanceCheckResult = {
      prUrl,
      hasConflicts,
      ciStatus,
      unresolvedComments,
      isApproved,
      issues,
    }

    logger.info({ prUrl, issueCount: issues.length, ciStatus, hasConflicts }, 'PR check complete')
    return result
  }

  private async getPRStatus(
    owner: string,
    repo: string,
    prUrl: string
  ): Promise<{
    state: string
    statuses: Array<{ state: string; context: string; target_url: string | null }>
  }> {
    const { owner: o, repo: r, number: pullNumber } = parsePRUrl(prUrl)
    const prData = await this.octokit.rest.pulls.get({ owner: o, repo: r, pull_number: pullNumber })
    const sha = prData.data.head.sha
    const statusData = await this.octokit.rest.repos.getCombinedStatusForRef({
      owner,
      repo,
      ref: sha,
    })
    return { state: statusData.data.state, statuses: statusData.data.statuses }
  }

  private mapCIStatus(state: string): 'passing' | 'failing' | 'pending' {
    switch (state) {
      case 'success':
        return 'passing'
      case 'failure':
      case 'error':
        return 'failing'
      default:
        return 'pending'
    }
  }

  private countUnresolvedComments(comments: Array<{ in_reply_to_id?: number }>): number {
    return comments.filter((c) => !c.in_reply_to_id).length
  }
}
