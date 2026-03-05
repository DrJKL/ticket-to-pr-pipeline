import { createLogger } from '@pipeline/logger'
import type { OrchestratorEvent, EventType } from '../types.js'

const logger = createLogger({ service: 'github-poller' })

export interface GitHubPollerConfig {
  githubUser: string
  repos: string[]
  pollIntervalMs: number
}

export interface ClassifiedPR {
  type: 'review_request' | 'own_pr' | 'coderabbit'
  repo: string
  number: number
  author: string
  labels: string[]
  ciStatus: string
  url: string
  head: { ref: string; sha: string }
  base: { ref: string }
}

export interface ClassifiedIssue {
  type: 'issue' | 'coderabbit'
  repo: string
  number: number
  author: string
  labels: string[]
  url: string
}

interface OctokitLike {
  rest: {
    pulls: {
      list: (params: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> }>
    }
    issues: {
      list: (params: Record<string, unknown>) => Promise<{ data: Array<Record<string, unknown>> }>
    }
    repos: {
      getCombinedStatusForRef: (
        params: Record<string, unknown>
      ) => Promise<{ data: { state: string } }>
    }
  }
}

interface RedisLike {
  sadd: (key: string, ...members: string[]) => Promise<number>
  sismember: (key: string, member: string) => Promise<number>
}

let eventCounter = 0

export class GitHubPoller {
  private octokit: OctokitLike
  private redis: RedisLike | null
  private config: GitHubPollerConfig
  private knownPRs = new Set<string>()
  private knownIssues = new Set<string>()
  private polling = false

  constructor(deps: { octokit: OctokitLike; redis?: RedisLike | null; config: GitHubPollerConfig }) {
    this.octokit = deps.octokit
    this.redis = deps.redis ?? null
    this.config = deps.config
  }

  async poll(): Promise<OrchestratorEvent[]> {
    if (this.polling) {
      logger.warn({}, 'Poll already in progress, skipping')
      return []
    }

    this.polling = true
    try {
      const events: OrchestratorEvent[] = []
      for (const repo of this.config.repos) {
        const prs = await this.pollPRs(repo)
        const issues = await this.pollIssues(repo)

        const newPRs = await this.detectChanges(prs, 'pr')
        const newIssues = await this.detectChanges(issues, 'issue')

        for (const pr of newPRs) {
          events.push(this.toEvent(pr as ClassifiedPR))
        }
        for (const issue of newIssues) {
          events.push(this.toIssueEvent(issue as ClassifiedIssue))
        }
      }
      return events
    } finally {
      this.polling = false
    }
  }

  async pollPRs(repo: string): Promise<ClassifiedPR[]> {
    const [owner, repoName] = repo.split('/')
    const allPRs: ClassifiedPR[] = []

    try {
      let page = 1
      while (true) {
        const { data } = await this.octokit.rest.pulls.list({
          owner,
          repo: repoName,
          state: 'open',
          per_page: 100,
          page,
        })

        if (data.length === 0) break

        for (const pr of data) {
          const author = (pr.user as { login: string }).login
          const requestedReviewers = (pr.requested_reviewers as { login: string }[]) ?? []
          const isReviewer = requestedReviewers.some(
            (r) => r.login === this.config.githubUser
          )
          const isAuthor = author === this.config.githubUser
          const isCodeRabbit = author === 'coderabbitai[bot]'

          if (!isReviewer && !isAuthor) continue

          let ciStatus = 'unknown'
          try {
            const head = pr.head as { ref: string; sha: string }
            const statusResp = await this.octokit.rest.repos.getCombinedStatusForRef({
              owner,
              repo: repoName,
              ref: head.sha,
            })
            ciStatus = statusResp.data.state
          } catch {
            // CI status fetch failure is non-critical
          }

          const labels = ((pr.labels as { name: string }[]) ?? []).map((l) => l.name)
          const head = pr.head as { ref: string; sha: string }
          const base = pr.base as { ref: string }

          let type: ClassifiedPR['type'] = 'own_pr'
          if (isCodeRabbit) {
            type = 'coderabbit'
          } else if (isReviewer) {
            type = 'review_request'
          }

          allPRs.push({
            type,
            repo,
            number: pr.number as number,
            author,
            labels,
            ciStatus,
            url: pr.html_url as string,
            head,
            base,
          })
        }

        if (data.length < 100) break
        page++
      }
    } catch (error: unknown) {
      this.handleApiError(error, `pollPRs(${repo})`)
    }

    return allPRs
  }

  async pollIssues(repo: string): Promise<ClassifiedIssue[]> {
    const [owner, repoName] = repo.split('/')
    const allIssues: ClassifiedIssue[] = []

    try {
      const { data } = await this.octokit.rest.issues.list({
        owner,
        repo: repoName,
        state: 'open',
        assignee: this.config.githubUser,
        per_page: 100,
      })

      for (const issue of data) {
        // Skip pull requests (GitHub API returns them in issues endpoint)
        if (issue.pull_request) continue

        const author = (issue.user as { login: string }).login
        const isCodeRabbit = author === 'coderabbitai[bot]'
        const labels = ((issue.labels as { name: string }[]) ?? []).map((l) => l.name)

        allIssues.push({
          type: isCodeRabbit ? 'coderabbit' : 'issue',
          repo,
          number: issue.number as number,
          author,
          labels,
          url: issue.html_url as string,
        })
      }
    } catch (error: unknown) {
      this.handleApiError(error, `pollIssues(${repo})`)
    }

    return allIssues
  }

  async detectChanges(
    items: Array<ClassifiedPR | ClassifiedIssue>,
    kind: 'pr' | 'issue'
  ): Promise<Array<ClassifiedPR | ClassifiedIssue>> {
    const newItems: Array<ClassifiedPR | ClassifiedIssue> = []
    const redisKey = `poller:known:${kind}s`

    for (const item of items) {
      const dedupKey = `${item.repo}#${item.number}`

      // Check Redis first, fall back to in-memory
      let isKnown = false
      if (this.redis) {
        try {
          isKnown = (await this.redis.sismember(redisKey, dedupKey)) === 1
        } catch {
          logger.warn({ dedupKey }, 'Redis sismember failed, falling back to in-memory')
          isKnown = kind === 'pr' ? this.knownPRs.has(dedupKey) : this.knownIssues.has(dedupKey)
        }
      } else {
        isKnown = kind === 'pr' ? this.knownPRs.has(dedupKey) : this.knownIssues.has(dedupKey)
      }

      if (isKnown) continue

      // Mark as known
      if (this.redis) {
        try {
          await this.redis.sadd(redisKey, dedupKey)
        } catch {
          logger.warn({ dedupKey }, 'Redis sadd failed, falling back to in-memory')
          if (kind === 'pr') this.knownPRs.add(dedupKey)
          else this.knownIssues.add(dedupKey)
        }
      } else {
        if (kind === 'pr') this.knownPRs.add(dedupKey)
        else this.knownIssues.add(dedupKey)
      }

      newItems.push(item)
    }

    return newItems
  }

  private toEvent(pr: ClassifiedPR): OrchestratorEvent {
    let eventType: EventType
    if (pr.type === 'coderabbit') {
      eventType = 'CODERABBIT_TASK'
    } else if (pr.type === 'review_request') {
      eventType = 'REVIEW_REQUEST'
    } else {
      eventType = 'NEW_TASK'
    }

    eventCounter++
    return {
      id: `ghp-${eventCounter}`,
      type: eventType,
      source: 'github',
      payload: {
        repo: pr.repo,
        number: pr.number,
        author: pr.author,
        labels: pr.labels,
        ciStatus: pr.ciStatus,
        url: pr.url,
        head: pr.head,
        base: pr.base,
      },
      priority: eventType === 'REVIEW_REQUEST' ? 1 : 3,
      idempotencyKey: `${eventType}:${pr.repo}#${pr.number}`,
      createdAt: new Date(),
    }
  }

  private toIssueEvent(issue: ClassifiedIssue): OrchestratorEvent {
    const eventType: EventType = issue.type === 'coderabbit' ? 'CODERABBIT_TASK' : 'NEW_TASK'

    eventCounter++
    return {
      id: `ghp-${eventCounter}`,
      type: eventType,
      source: 'github',
      payload: {
        repo: issue.repo,
        number: issue.number,
        author: issue.author,
        labels: issue.labels,
        url: issue.url,
      },
      priority: 3,
      idempotencyKey: `${eventType}:${issue.repo}#${issue.number}`,
      createdAt: new Date(),
    }
  }

  private handleApiError(error: unknown, context: string): void {
    const status = (error as { status?: number }).status
    if (status === 403) {
      logger.warn({ context, status }, 'GitHub API rate limit hit, skipping')
    } else if (status !== undefined && status >= 500) {
      logger.warn({ context, status }, 'GitHub API server error, skipping')
    } else {
      logger.error({ context, error }, 'Unexpected GitHub API error')
    }
  }
}
