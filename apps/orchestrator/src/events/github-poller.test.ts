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

  describe('toEvent (via poll)', () => {
    it('converts coderabbit PR to CODERABBIT_TASK event', async () => {
      const pr = createMockGitHubPR({
        number: 10,
        user: { login: 'coderabbitai[bot]' },
        requested_reviewers: [{ login: 'c-byrne' }],
        labels: [{ name: 'auto' }],
        head: { ref: 'cb-fix', sha: 'sha-cb' },
        base: { ref: 'main' },
        html_url: 'https://github.com/owner/repo/pull/10',
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await poller.poll()

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        type: 'CODERABBIT_TASK',
        source: 'github',
        payload: {
          repo: 'owner/repo',
          number: 10,
          author: 'coderabbitai[bot]',
          labels: ['auto'],
          ciStatus: 'success',
          url: 'https://github.com/owner/repo/pull/10',
          head: { ref: 'cb-fix', sha: 'sha-cb' },
          base: { ref: 'main' },
        },
        idempotencyKey: 'CODERABBIT_TASK:owner/repo#10',
      })
    })

    it('converts review_request PR to REVIEW_REQUEST event with priority 1', async () => {
      const pr = createMockGitHubPR({
        number: 20,
        user: { login: 'someone' },
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await poller.poll()

      expect(events).toHaveLength(1)
      expect(events[0].type).toBe('REVIEW_REQUEST')
      expect(events[0].priority).toBe(1)
      expect(events[0].idempotencyKey).toBe('REVIEW_REQUEST:owner/repo#20')
    })

    it('converts own_pr to NEW_TASK event with priority 3', async () => {
      const pr = createMockGitHubPR({
        number: 30,
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await poller.poll()

      expect(events).toHaveLength(1)
      expect(events[0].type).toBe('NEW_TASK')
      expect(events[0].priority).toBe(3)
      expect(events[0].idempotencyKey).toBe('NEW_TASK:owner/repo#30')
    })

    it('event has id, source, and createdAt', async () => {
      const pr = createMockGitHubPR({
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await poller.poll()

      expect(events[0].id).toMatch(/^ghp-\d+$/)
      expect(events[0].source).toBe('github')
      expect(events[0].createdAt).toBeInstanceOf(Date)
    })
  })

  describe('toIssueEvent (via poll)', () => {
    it('converts coderabbit issue to CODERABBIT_TASK event with priority 3', async () => {
      const issue = createMockGitHubIssue({
        number: 5,
        user: { login: 'coderabbitai[bot]' },
        labels: [{ name: 'coderabbit' }],
        html_url: 'https://github.com/owner/repo/issues/5',
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [] })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const events = await poller.poll()

      expect(events).toHaveLength(1)
      expect(events[0]).toMatchObject({
        type: 'CODERABBIT_TASK',
        source: 'github',
        priority: 3,
        payload: {
          repo: 'owner/repo',
          number: 5,
          author: 'coderabbitai[bot]',
          labels: ['coderabbit'],
          url: 'https://github.com/owner/repo/issues/5',
        },
        idempotencyKey: 'CODERABBIT_TASK:owner/repo#5',
      })
    })

    it('converts regular issue to NEW_TASK event with priority 3', async () => {
      const issue = createMockGitHubIssue({
        number: 6,
        user: { login: 'human-user' },
        html_url: 'https://github.com/owner/repo/issues/6',
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [] })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const events = await poller.poll()

      expect(events).toHaveLength(1)
      expect(events[0].type).toBe('NEW_TASK')
      expect(events[0].priority).toBe(3)
      expect(events[0].idempotencyKey).toBe('NEW_TASK:owner/repo#6')
      expect(events[0].payload).toMatchObject({
        repo: 'owner/repo',
        number: 6,
        author: 'human-user',
      })
    })
  })

  describe('handleApiError (via pollPRs/pollIssues)', () => {
    it('handles error without status code (unexpected)', async () => {
      octokit.rest.pulls.list.mockRejectedValue(new Error('network fail'))

      const result = await poller.pollPRs('owner/repo')

      expect(result).toEqual([])
    })

    it('handles non-403 non-5xx status as unexpected error', async () => {
      const error = Object.assign(new Error('not found'), { status: 404 })
      octokit.rest.pulls.list.mockRejectedValue(error)

      const result = await poller.pollPRs('owner/repo')

      expect(result).toEqual([])
    })

    it('handles issue API errors gracefully', async () => {
      const error = Object.assign(new Error('rate limit'), { status: 403 })
      octokit.rest.issues.list.mockRejectedValue(error)

      const result = await poller.pollIssues('owner/repo')

      expect(result).toEqual([])
    })

    it('handles issue API 5xx errors gracefully', async () => {
      const error = Object.assign(new Error('server error'), { status: 500 })
      octokit.rest.issues.list.mockRejectedValue(error)

      const result = await poller.pollIssues('owner/repo')

      expect(result).toEqual([])
    })

    it('handles issue API error without status', async () => {
      octokit.rest.issues.list.mockRejectedValue(new Error('timeout'))

      const result = await poller.pollIssues('owner/repo')

      expect(result).toEqual([])
    })
  })

  describe('poll() full orchestration', () => {
    it('returns events for both new PRs and issues combined', async () => {
      const pr = createMockGitHubPR({
        number: 1,
        user: { login: 'someone' },
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      const issue = createMockGitHubIssue({
        number: 2,
        user: { login: 'human' },
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const events = await poller.poll()

      expect(events).toHaveLength(2)
      expect(events[0].type).toBe('REVIEW_REQUEST')
      expect(events[1].type).toBe('NEW_TASK')
    })

    it('handles multiple repos', async () => {
      const multiRepoPoller = new GitHubPoller({
        octokit,
        config: { ...DEFAULT_CONFIG, repos: ['owner/repo1', 'owner/repo2'] },
      })

      const pr1 = createMockGitHubPR({
        number: 1,
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      const pr2 = createMockGitHubPR({
        number: 2,
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      octokit.rest.pulls.list
        .mockResolvedValueOnce({ data: [pr1] })
        .mockResolvedValueOnce({ data: [pr2] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await multiRepoPoller.poll()

      expect(events).toHaveLength(2)
      expect(octokit.rest.pulls.list).toHaveBeenCalledTimes(2)
      expect(octokit.rest.issues.list).toHaveBeenCalledTimes(2)
    })

    it('returns empty array when no PRs or issues found', async () => {
      octokit.rest.pulls.list.mockResolvedValue({ data: [] })
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      const events = await poller.poll()

      expect(events).toEqual([])
    })

    it('resets polling flag even if error occurs', async () => {
      octokit.rest.pulls.list.mockRejectedValue(new Error('fail'))
      octokit.rest.issues.list.mockResolvedValue({ data: [] })

      // poll() catches internally via pollPRs, so it shouldn't throw
      const events = await poller.poll()
      expect(events).toEqual([])

      // Verify we can poll again (polling flag was reset)
      octokit.rest.pulls.list.mockResolvedValue({ data: [] })
      const events2 = await poller.poll()
      expect(events2).toEqual([])
    })
  })

  describe('detectChanges with Redis edge cases', () => {
    it('falls back to in-memory when Redis sismember fails', async () => {
      const redis = {
        ...createMockRedis(),
        sadd: vi.fn().mockResolvedValue(1),
        sismember: vi.fn().mockRejectedValue(new Error('Redis down')),
      }
      const pollerWithRedis = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

      const pr = createMockGitHubPR({
        number: 99,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const prs = await pollerWithRedis.pollPRs('owner/repo')

      // First call: sismember fails, falls back to in-memory (not known), sadd succeeds
      const newPRs = await pollerWithRedis.detectChanges(prs, 'pr')
      expect(newPRs).toHaveLength(1)
    })

    it('falls back to in-memory when Redis sadd fails', async () => {
      const redis = {
        ...createMockRedis(),
        sadd: vi.fn().mockRejectedValue(new Error('Redis down')),
        sismember: vi.fn().mockResolvedValue(0),
      }
      const pollerWithRedis = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

      const pr = createMockGitHubPR({
        number: 88,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })

      const prs = await pollerWithRedis.pollPRs('owner/repo')
      const newPRs = await pollerWithRedis.detectChanges(prs, 'pr')
      expect(newPRs).toHaveLength(1)

      // Second call: sismember returns 0 but in-memory set should have it
      // Reset sismember to also fail so it falls back to in-memory
      redis.sismember.mockRejectedValue(new Error('Redis down'))
      const prs2 = await pollerWithRedis.pollPRs('owner/repo')
      const newPRs2 = await pollerWithRedis.detectChanges(prs2, 'pr')
      expect(newPRs2).toHaveLength(0)
    })

    it('uses knownIssues set for issue dedup (not knownPRs)', async () => {
      const issue = createMockGitHubIssue({
        number: 50,
        user: { login: 'human' },
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const issues = await poller.pollIssues('owner/repo')
      const newIssues = await poller.detectChanges(issues, 'issue')
      expect(newIssues).toHaveLength(1)

      // Same issue again should be deduped
      const issues2 = await poller.pollIssues('owner/repo')
      const newIssues2 = await poller.detectChanges(issues2, 'issue')
      expect(newIssues2).toHaveLength(0)

      // A PR with the same number should still be new (different set)
      const pr = createMockGitHubPR({
        number: 50,
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      const prs = await poller.pollPRs('owner/repo')
      const newPRs = await poller.detectChanges(prs, 'pr')
      expect(newPRs).toHaveLength(1)
    })

    it('falls back to in-memory for issues when Redis sismember fails', async () => {
      const redis = {
        ...createMockRedis(),
        sadd: vi.fn().mockResolvedValue(1),
        sismember: vi.fn().mockRejectedValue(new Error('Redis down')),
      }
      const pollerWithRedis = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

      const issue = createMockGitHubIssue({
        number: 77,
        user: { login: 'human' },
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const issues = await pollerWithRedis.pollIssues('owner/repo')
      const newIssues = await pollerWithRedis.detectChanges(issues, 'issue')
      expect(newIssues).toHaveLength(1)
    })

    it('falls back to in-memory for issues when Redis sadd fails', async () => {
      const redis = {
        ...createMockRedis(),
        sadd: vi.fn().mockRejectedValue(new Error('Redis down')),
        sismember: vi.fn().mockResolvedValue(0),
      }
      const pollerWithRedis = new GitHubPoller({ octokit, redis, config: DEFAULT_CONFIG })

      const issue = createMockGitHubIssue({
        number: 66,
        user: { login: 'human' },
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [issue] })

      const issues = await pollerWithRedis.pollIssues('owner/repo')
      const newIssues = await pollerWithRedis.detectChanges(issues, 'issue')
      expect(newIssues).toHaveLength(1)

      // Second call with sismember also failing should use in-memory
      redis.sismember.mockRejectedValue(new Error('Redis down'))
      const issues2 = await pollerWithRedis.pollIssues('owner/repo')
      const newIssues2 = await pollerWithRedis.detectChanges(issues2, 'issue')
      expect(newIssues2).toHaveLength(0)
    })
  })

  describe('CI status fetch failure', () => {
    it('sets ciStatus to unknown when getCombinedStatusForRef fails', async () => {
      const pr = createMockGitHubPR({
        number: 40,
        user: { login: 'someone' },
        requested_reviewers: [{ login: 'c-byrne' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [pr] })
      octokit.rest.repos.getCombinedStatusForRef.mockRejectedValue(new Error('status check failed'))

      const result = await poller.pollPRs('owner/repo')

      expect(result).toHaveLength(1)
      expect(result[0].ciStatus).toBe('unknown')
    })
  })

  describe('PR filtering', () => {
    it('skips PRs where user is neither reviewer nor author', async () => {
      const unrelatedPR = createMockGitHubPR({
        number: 999,
        user: { login: 'stranger' },
        requested_reviewers: [{ login: 'other-reviewer' }],
      })
      const myPR = createMockGitHubPR({
        number: 100,
        user: { login: 'c-byrne' },
        requested_reviewers: [],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [unrelatedPR, myPR] })

      const result = await poller.pollPRs('owner/repo')

      expect(result).toHaveLength(1)
      expect(result[0].number).toBe(100)
    })

    it('skips all PRs if none are relevant to the user', async () => {
      const unrelatedPR = createMockGitHubPR({
        number: 1,
        user: { login: 'stranger' },
        requested_reviewers: [{ login: 'other-reviewer' }],
      })
      octokit.rest.pulls.list.mockResolvedValue({ data: [unrelatedPR] })

      const result = await poller.pollPRs('owner/repo')

      expect(result).toHaveLength(0)
    })
  })

  describe('issue filtering', () => {
    it('skips pull requests returned by issues endpoint', async () => {
      const realIssue = createMockGitHubIssue({
        number: 1,
        user: { login: 'human' },
      })
      const prAsIssue = createMockGitHubIssue({
        number: 2,
        user: { login: 'human' },
        pull_request: { url: 'https://api.github.com/repos/owner/repo/pulls/2' },
      })
      octokit.rest.issues.list.mockResolvedValue({ data: [realIssue, prAsIssue] })

      const result = await poller.pollIssues('owner/repo')

      expect(result).toHaveLength(1)
      expect(result[0].number).toBe(1)
    })
  })
})
