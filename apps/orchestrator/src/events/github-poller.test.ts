import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  createMockGitHubPR,
  createMockGitHubIssue,
  createMockRedis,
  resetOrchestratorCounter,
} from '@pipeline/shared'
import { GitHubPoller } from './github-poller.js'
import type { GitHubPollerConfig } from './github-poller.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

function createMockOctokit() {
  return {
    rest: {
      pulls: { list: vi.fn() },
      issues: { list: vi.fn() },
      repos: { getCombinedStatusForRef: vi.fn() },
    },
  }
}

const DEFAULT_CONFIG: GitHubPollerConfig = {
  githubUser: 'c-byrne',
  repos: ['owner/repo'],
  pollIntervalMs: 30_000,
}

describe('GitHubPoller', () => {
  let octokit: ReturnType<typeof createMockOctokit>
  let poller: GitHubPoller

  beforeEach(() => {
    resetOrchestratorCounter()
    octokit = createMockOctokit()
    octokit.rest.pulls.list.mockResolvedValue({ data: [] })
    octokit.rest.issues.list.mockResolvedValue({ data: [] })
    octokit.rest.repos.getCombinedStatusForRef.mockResolvedValue({
      data: { state: 'success' },
    })
    poller = new GitHubPoller({ octokit, config: DEFAULT_CONFIG })
  })

  describe('pollPRs', () => {
    it('fetches PRs assigned to configured user', async () => {
      const pr = createMockGitHubPR({ requested_reviewers: [{ login: 'c-byrne' }] })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const result = await poller.pollPRs('owner/repo')

      expect(octokit.rest.pulls.list).toHaveBeenCalledWith(
        expect.objectContaining({ owner: 'owner', repo: 'repo', state: 'open' })
      )
      expect(result).toHaveLength(1)
    })

    it('filters to only open PRs', async () => {
      const openPR = createMockGitHubPR({
        state: 'open',
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [openPR] })

      const result = await poller.pollPRs('owner/repo')

      expect(octokit.rest.pulls.list).toHaveBeenCalledWith(
        expect.objectContaining({ state: 'open' })
      )
      expect(result).toHaveLength(1)
    })

    it('deduplicates against known PR set (Redis)', async () => {
      const sets = new Map<string, Set<string>>()
      const redis = {
        ...createMockRedis(),
        sadd: vi.fn(async (key: string, ...members: string[]) => {
          if (!sets.has(key)) sets.set(key, new Set())
          const s = sets.get(key)!
          let added = 0
          for (const m of members) {
            if (!s.has(m)) {
              s.add(m)
              added++
            }
          }
          return added
        }),
        sismember: vi.fn(async (key: string, member: string) => {
          return sets.get(key)?.has(member) ? 1 : 0
        }),
      }
      const pollerWithRedis = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

      const pr = createMockGitHubPR({
        number: 42,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      // First poll: new
      const first = await pollerWithRedis.pollPRs('owner/repo')
      const newFirst = await pollerWithRedis.detectChanges(first, 'pr')
      expect(newFirst).toHaveLength(1)

      // Second poll: already known
      const second = await pollerWithRedis.pollPRs('owner/repo')
      const newSecond = await pollerWithRedis.detectChanges(second, 'pr')
      expect(newSecond).toHaveLength(0)
    })

    it('returns empty array when no new PRs found', async () => {
      octokit.rest.pulls.list.mockResolvedValue({ data: [] })

      const result = await poller.pollPRs('owner/repo')

      expect(result).toEqual([])
    })

    it('classifies PR as review request when assigned as reviewer', async () => {
      const pr = createMockGitHubPR({
        user: { login: 'someone-else' },
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const result = await poller.pollPRs('owner/repo')

      expect(result[0].type).toBe('review_request')
    })

    it('classifies PR as own PR when user is author', async () => {
      const pr = createMockGitHubPR({
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const result = await poller.pollPRs('owner/repo')

      expect(result[0].type).toBe('own_pr')
    })

    it('detects CodeRabbit issues (author = coderabbitai[bot])', async () => {
      const pr = createMockGitHubPR({
        user: { login: 'coderabbitai[bot]' },
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const result = await poller.pollPRs('owner/repo')

      expect(result[0].type).toBe('coderabbit')
    })

    it('handles GitHub API rate limit (403) gracefully — logs + skips', async () => {
      const error = Object.assign(new Error('rate limit'), { status: 403 })
      octokit.rest.pulls.list.mockRejectedValue(error)

      const result = await poller.pollPRs('owner/repo')

      expect(result).toEqual([])
    })

    it('handles GitHub API 5xx — logs + skips', async () => {
      const error = Object.assign(new Error('server error'), { status: 502 })
      octokit.rest.pulls.list.mockRejectedValue(error)

      const result = await poller.pollPRs('owner/repo')

      expect(result).toEqual([])
    })

    it('paginates beyond 100 results', async () => {
      const page1 = Array.from({ length: 100 }, (_, i) =>
        createMockGitHubPR({
          number: i + 1,
          requested_reviewers: [{ login: 'c-byrne' }],
        })
      )
      const page2 = [
        createMockGitHubPR({
          number: 101,
          requested_reviewers: [{ login: 'c-byrne' }],
        }),
      ]

      octokit.rest.pulls.list
        .mockResolvedValueOnce({ data: page1 })
        .mockResolvedValueOnce({ data: page2 })

      const result = await poller.pollPRs('owner/repo')

      expect(result).toHaveLength(101)
      expect(octokit.rest.pulls.list).toHaveBeenCalledTimes(2)
      expect(octokit.rest.pulls.list).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
    })

    it('includes PR metadata (repo, number, author, labels, CI status)', async () => {
      const pr = createMockGitHubPR({
        number: 55,
        user: { login: 'author-user' },
        requested_reviewers: [{ login: 'c-byrne' }],
        labels: [{ name: 'bug' }, { name: 'urgent' }],
        head: { ref: 'fix-branch', sha: 'abc123' },
        base: { ref: 'main' },
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.repos.getCombinedStatusForRef.mockResolvedValue({
        data: { state: 'pending' },
      })

      const result = await poller.pollPRs('owner/repo')

      expect(result[0]).toMatchObject({
        repo: 'owner/repo',
        number: 55,
        author: 'author-user',
        labels: ['bug', 'urgent'],
        ciStatus: 'pending',
        head: { ref: 'fix-branch', sha: 'abc123' },
        base: { ref: 'main' },
      })
    })
  })

  describe('pollIssues', () => {
    it('fetches issues assigned to configured user', async () => {
      const issue = createMockGitHubIssue({
        assignees: [{ login: 'c-byrne' }],
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const result = await poller.pollIssues('owner/repo')

      expect(octokit.rest.issues.list).toHaveBeenCalledWith(
        expect.objectContaining({
          owner: 'owner',
          repo: 'repo',
          assignee: 'c-byrne',
        })
      )
      expect(result).toHaveLength(1)
    })

    it('filters to only open issues', async () => {
      const issue = createMockGitHubIssue({
        state: 'open',
        assignees: [{ login: 'c-byrne' }],
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const result = await poller.pollIssues('owner/repo')

      expect(octokit.rest.issues.list).toHaveBeenCalledWith(
        expect.objectContaining({ state: 'open' })
      )
      expect(result).toHaveLength(1)
    })

    it('separates CodeRabbit issues from regular issues', async () => {
      const regularIssue = createMockGitHubIssue({
        user: { login: 'human-user' },
      })
      const coderabbitIssue = createMockGitHubIssue({
        user: { login: 'coderabbitai[bot]' },
      })
      octokit.rest.issues.list.mockResolvedValue({
        data: [regularIssue, coderabbitIssue],
      })

      const result = await poller.pollIssues('owner/repo')

      expect(result).toHaveLength(2)
      expect(result[0].type).toBe('issue')
      expect(result[1].type).toBe('coderabbit')
    })
  })

  describe('detectChanges', () => {
    it('detects newly assigned PRs', async () => {
      const pr = createMockGitHubPR({
        number: 10,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const prs = await poller.pollPRs('owner/repo')
      const newPRs = await poller.detectChanges(prs, 'pr')

      expect(newPRs).toHaveLength(1)
    })

    it('does not re-emit PRs already in processing', async () => {
      const pr = createMockGitHubPR({
        number: 10,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const prs1 = await poller.pollPRs('owner/repo')
      await poller.detectChanges(prs1, 'pr')

      const prs2 = await poller.pollPRs('owner/repo')
      const newPRs = await poller.detectChanges(prs2, 'pr')

      expect(newPRs).toHaveLength(0)
    })
  })

  describe('polling lifecycle', () => {
    it('skips poll if previous poll still running (mutex)', async () => {
      let resolveFirst: () => void
      const firstPollPromise = new Promise<void>((r) => {
        resolveFirst = r
      })

      octokit.rest.pulls.list.mockImplementation(
        () =>
          new Promise((resolve) => {
            firstPollPromise.then(() => resolve({ data: [] }))
          })
      )
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const poll1 = poller.poll()
      const poll2Result = await poller.poll()

      expect(poll2Result).toEqual([])

      resolveFirst!()
      await poll1
    })
  })
})
