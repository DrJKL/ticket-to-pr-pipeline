import { describe, it, expect, vi } from 'vitest'
import { parsePRUrl, PRChecker } from './pr-checker.js'
import type { OctokitLike } from './pr-checker.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

const PR_URL = 'https://github.com/owner/repo/pull/42'

function createMockOctokit(
  overrides: {
    prData?: Partial<{
      mergeable_state: string
      mergeable: boolean
      head: { sha: string }
      state: string
      merged: boolean
    }>
    statusData?: Partial<{
      state: string
      statuses: Array<{ state: string; context: string; target_url: string | null }>
    }>
    comments?: Array<{
      id: number
      body: string
      path: string
      line: number | null
      in_reply_to_id?: number
    }>
  } = {}
): OctokitLike {
  const defaultPR = {
    mergeable_state: 'clean',
    mergeable: true,
    head: { sha: 'abc123' },
    state: 'open',
    merged: false,
    ...overrides.prData,
  }

  const defaultStatus = {
    state: 'success',
    statuses: [],
    ...overrides.statusData,
  }

  return {
    rest: {
      pulls: {
        get: vi.fn().mockResolvedValue({ data: defaultPR }),
        listReviewComments: vi.fn().mockResolvedValue({ data: overrides.comments ?? [] }),
      },
      repos: {
        getCombinedStatusForRef: vi.fn().mockResolvedValue({ data: defaultStatus }),
      },
    },
  }
}

describe('parsePRUrl', () => {
  it('parses a valid PR URL', () => {
    const result = parsePRUrl('https://github.com/owner/repo/pull/42')
    expect(result).toEqual({ owner: 'owner', repo: 'repo', number: 42 })
  })

  it('parses URL with different owner/repo names', () => {
    const result = parsePRUrl('https://github.com/comfyanonymous/ComfyUI/pull/1234')
    expect(result).toEqual({ owner: 'comfyanonymous', repo: 'ComfyUI', number: 1234 })
  })

  it('parses URL with trailing slash', () => {
    const result = parsePRUrl('https://github.com/owner/repo/pull/42/')
    expect(result).toEqual({ owner: 'owner', repo: 'repo', number: 42 })
  })

  it('parses URL with extra path segments after number', () => {
    const result = parsePRUrl('https://github.com/owner/repo/pull/42/files')
    expect(result).toEqual({ owner: 'owner', repo: 'repo', number: 42 })
  })

  it('parses URL with query parameters', () => {
    const result = parsePRUrl('https://github.com/owner/repo/pull/42?diff=unified')
    expect(result).toEqual({ owner: 'owner', repo: 'repo', number: 42 })
  })

  it('throws on invalid URL — no pull segment', () => {
    expect(() => parsePRUrl('https://github.com/owner/repo/issues/42')).toThrow(
      'Invalid PR URL: https://github.com/owner/repo/issues/42'
    )
  })

  it('throws on completely invalid URL', () => {
    expect(() => parsePRUrl('not-a-url')).toThrow('Invalid PR URL: not-a-url')
  })

  it('throws on empty string', () => {
    expect(() => parsePRUrl('')).toThrow('Invalid PR URL: ')
  })

  it('throws on URL missing PR number', () => {
    expect(() => parsePRUrl('https://github.com/owner/repo/pull/')).toThrow('Invalid PR URL')
  })

  it('throws on URL with non-numeric PR number', () => {
    expect(() => parsePRUrl('https://github.com/owner/repo/pull/abc')).toThrow('Invalid PR URL')
  })
})

describe('PRChecker', () => {
  describe('checkPR — clean PR', () => {
    it('returns no issues for a clean PR', async () => {
      const octokit = createMockOctokit()
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.prUrl).toBe(PR_URL)
      expect(result.hasConflicts).toBe(false)
      expect(result.ciStatus).toBe('passing')
      expect(result.unresolvedComments).toBe(0)
      expect(result.isApproved).toBe(true)
      expect(result.issues).toEqual([])
    })

    it('calls correct GitHub API endpoints', async () => {
      const octokit = createMockOctokit()
      const checker = new PRChecker({ octokit })

      await checker.checkPR(PR_URL)

      expect(octokit.rest.pulls.get).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        pull_number: 42,
      })
      expect(octokit.rest.pulls.listReviewComments).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        pull_number: 42,
      })
      expect(octokit.rest.repos.getCombinedStatusForRef).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        ref: 'abc123',
      })
    })
  })

  describe('checkPR — merge conflicts', () => {
    it('detects conflicts when mergeable_state is dirty', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'dirty', mergeable: true },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.hasConflicts).toBe(true)
      expect(result.issues).toHaveLength(1)
      expect(result.issues[0]!.type).toBe('conflict')
      expect(result.issues[0]!.fixable).toBe(true)
      expect(result.issues[0]!.details).toEqual({ mergeable_state: 'dirty' })
    })

    it('detects conflicts when mergeable is false', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'blocked', mergeable: false },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.hasConflicts).toBe(true)
      expect(result.issues).toContainEqual(expect.objectContaining({ type: 'conflict' }))
    })

    it('not approved when mergeable_state is not clean', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'dirty' },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.isApproved).toBe(false)
    })
  })

  describe('checkPR — CI status', () => {
    it('reports failing CI when combined status is failure', async () => {
      const failingStatuses = [
        { state: 'failure', context: 'ci/test', target_url: 'https://ci.example.com/1' },
        { state: 'success', context: 'ci/lint', target_url: null },
      ]
      const octokit = createMockOctokit({
        statusData: { state: 'failure', statuses: failingStatuses },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('failing')
      expect(result.issues).toContainEqual(expect.objectContaining({ type: 'ci_failure' }))
      // Only failing statuses should be included in details
      const ciIssue = result.issues.find((i) => i.type === 'ci_failure')!
      const statuses = ciIssue.details.statuses as Array<{
        context: string
        target_url: string | null
      }>
      expect(statuses).toHaveLength(1)
      expect(statuses[0]!.context).toBe('ci/test')
      expect(statuses[0]!.target_url).toBe('https://ci.example.com/1')
    })

    it('reports failing CI when combined status is error', async () => {
      const octokit = createMockOctokit({
        statusData: { state: 'error', statuses: [] },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('failing')
    })

    it('reports pending CI', async () => {
      const octokit = createMockOctokit({
        statusData: { state: 'pending', statuses: [] },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('pending')
      // pending CI should NOT produce a ci_failure issue
      expect(result.issues).toEqual([])
    })

    it('maps unknown CI state to pending', async () => {
      const octokit = createMockOctokit({
        statusData: { state: 'some_unknown_state', statuses: [] },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('pending')
      expect(result.issues).toEqual([])
    })

    it('maps success CI state to passing', async () => {
      const octokit = createMockOctokit({
        statusData: { state: 'success', statuses: [] },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('passing')
      expect(result.issues).toEqual([])
    })

    it('ci_failure issue does not include passing statuses in details', async () => {
      const statuses = [
        { state: 'failure', context: 'ci/test', target_url: null },
        { state: 'success', context: 'ci/build', target_url: null },
        { state: 'failure', context: 'ci/lint', target_url: 'https://ci.example.com/lint' },
      ]
      const octokit = createMockOctokit({
        statusData: { state: 'failure', statuses },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      const ciIssue = result.issues.find((i) => i.type === 'ci_failure')!
      const failedStatuses = ciIssue.details.statuses as Array<{ context: string }>
      expect(failedStatuses).toHaveLength(2)
      expect(failedStatuses.map((s) => s.context)).toEqual(['ci/test', 'ci/lint'])
    })
  })

  describe('checkPR — review comments', () => {
    it('counts top-level comments as unresolved', async () => {
      const comments = [
        { id: 1, body: 'Fix this', path: 'src/a.ts', line: 10 },
        { id: 2, body: 'And this', path: 'src/b.ts', line: 20 },
      ]
      const octokit = createMockOctokit({ comments })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.unresolvedComments).toBe(2)
      expect(result.issues).toHaveLength(1)
      expect(result.issues[0]!.type).toBe('review_comment')
      expect(result.issues[0]!.details.count).toBe(2)
    })

    it('excludes reply comments from unresolved count', async () => {
      const comments = [
        { id: 1, body: 'Fix this', path: 'src/a.ts', line: 10 },
        { id: 2, body: 'Done', path: 'src/a.ts', line: 10, in_reply_to_id: 1 },
      ]
      const octokit = createMockOctokit({ comments })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.unresolvedComments).toBe(1)
    })

    it('returns 0 unresolved when all comments are replies', async () => {
      const comments = [
        { id: 2, body: 'reply 1', path: 'src/a.ts', line: 10, in_reply_to_id: 1 },
        { id: 3, body: 'reply 2', path: 'src/a.ts', line: 10, in_reply_to_id: 1 },
      ]
      const octokit = createMockOctokit({ comments })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.unresolvedComments).toBe(0)
      expect(result.issues).toEqual([])
    })

    it('returns 0 unresolved for empty comments array', async () => {
      const octokit = createMockOctokit({ comments: [] })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.unresolvedComments).toBe(0)
      expect(result.issues).toEqual([])
    })

    it('includes comment details in issue (id, body, path)', async () => {
      const comments = [
        { id: 101, body: 'Please fix the naming', path: 'src/utils.ts', line: 5 },
        { id: 102, body: 'Acknowledged', path: 'src/utils.ts', line: 5, in_reply_to_id: 101 },
        { id: 103, body: 'Missing types', path: 'src/types.ts', line: 12 },
      ]
      const octokit = createMockOctokit({ comments })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      const commentIssue = result.issues.find((i) => i.type === 'review_comment')!
      const issueComments = commentIssue.details.comments as Array<{
        id: number
        body: string
        path: string
      }>
      expect(issueComments).toHaveLength(2)
      expect(issueComments).toContainEqual({
        id: 101,
        body: 'Please fix the naming',
        path: 'src/utils.ts',
      })
      expect(issueComments).toContainEqual({
        id: 103,
        body: 'Missing types',
        path: 'src/types.ts',
      })
    })
  })

  describe('checkPR — multiple issues', () => {
    it('reports all issues when PR has conflicts, CI failure, and comments', async () => {
      const comments = [{ id: 1, body: 'Fix', path: 'a.ts', line: 1 }]
      const statuses = [{ state: 'failure', context: 'ci/test', target_url: null }]
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'dirty', mergeable: false },
        statusData: { state: 'failure', statuses },
        comments,
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.hasConflicts).toBe(true)
      expect(result.ciStatus).toBe('failing')
      expect(result.unresolvedComments).toBe(1)
      expect(result.isApproved).toBe(false)
      expect(result.issues).toHaveLength(3)

      const issueTypes = result.issues.map((i) => i.type)
      expect(issueTypes).toContain('conflict')
      expect(issueTypes).toContain('ci_failure')
      expect(issueTypes).toContain('review_comment')
    })

    it('order of issues is conflict, then ci_failure, then review_comment', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'dirty', mergeable: false },
        statusData: {
          state: 'failure',
          statuses: [{ state: 'failure', context: 'ci/test', target_url: null }],
        },
        comments: [{ id: 1, body: 'Fix', path: 'a.ts', line: 1 }],
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.issues[0]!.type).toBe('conflict')
      expect(result.issues[1]!.type).toBe('ci_failure')
      expect(result.issues[2]!.type).toBe('review_comment')
    })
  })

  describe('checkPR — getPRStatus integration', () => {
    it('fetches combined status using head SHA from PR data', async () => {
      const octokit = createMockOctokit({
        prData: { head: { sha: 'deadbeef' } },
      })
      const checker = new PRChecker({ octokit })

      await checker.checkPR(PR_URL)

      expect(octokit.rest.repos.getCombinedStatusForRef).toHaveBeenCalledWith({
        owner: 'owner',
        repo: 'repo',
        ref: 'deadbeef',
      })
    })
  })

  describe('checkPR — edge cases', () => {
    it('handles PR URL with different org/repo format', async () => {
      const url = 'https://github.com/my-org/my-repo/pull/999'
      const octokit = createMockOctokit()
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(url)

      expect(result.prUrl).toBe(url)
      expect(octokit.rest.pulls.get).toHaveBeenCalledWith({
        owner: 'my-org',
        repo: 'my-repo',
        pull_number: 999,
      })
    })

    it('pending CI does not produce ci_failure issue', async () => {
      const octokit = createMockOctokit({
        statusData: {
          state: 'pending',
          statuses: [{ state: 'pending', context: 'ci/build', target_url: null }],
        },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.ciStatus).toBe('pending')
      expect(result.issues.find((i) => i.type === 'ci_failure')).toBeUndefined()
    })

    it('conflict issue includes mergeable_state in details', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'dirty' },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      const conflictIssue = result.issues.find((i) => i.type === 'conflict')!
      expect(conflictIssue.details.mergeable_state).toBe('dirty')
    })

    it('mergeable_state=unstable with mergeable=true is not a conflict', async () => {
      const octokit = createMockOctokit({
        prData: { mergeable_state: 'unstable', mergeable: true },
      })
      const checker = new PRChecker({ octokit })

      const result = await checker.checkPR(PR_URL)

      expect(result.hasConflicts).toBe(false)
      expect(result.issues.find((i) => i.type === 'conflict')).toBeUndefined()
    })
  })
})
