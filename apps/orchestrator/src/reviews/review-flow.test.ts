import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ReviewFlow } from './review-flow.js'
import type { ReviewFlowConfig } from './review-flow.js'
import { CodeRabbitFlow } from './coderabbit-flow.js'
import {
  createMockReviewFinding,
  createMockReviewSelectionCallback,
  createMockGitHubIssue,
} from '@pipeline/shared'
import type { Timer } from '../types.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}))

function createMocks() {
  const timerCallbacks = new Map<string, (timer: Timer) => void>()

  const mockTimerManager = {
    createTimer: vi.fn((_type: 'settle', targetId: string, callback: (timer: Timer) => void) => {
      timerCallbacks.set(targetId, callback)
      return {
        id: `${targetId}:settle`,
        type: 'settle' as const,
        targetId,
        expiresAt: new Date(),
        metadata: {},
        resetCount: 0,
      }
    }),
    resetTimer: vi.fn(),
    cancelTimer: vi.fn(),
  }

  const mockDispatchEngine = {
    dispatch: vi
      .fn()
      .mockResolvedValue({ success: true, workerId: 'w1', sessionName: 's1', branch: 'b1' }),
  }

  const mockSlackService = {
    sendReviewFindings: vi.fn().mockResolvedValue({ ts: '123.456' }),
    threadReply: vi.fn().mockResolvedValue(undefined),
  }

  const mockMessageBuilder = {
    buildReviewFindingsMessage: vi
      .fn()
      .mockReturnValue({ blocks: [{ type: 'section' }], text: 'Review findings' }),
  }

  const mockOctokit = {
    rest: {
      pulls: {
        createReview: vi.fn().mockResolvedValue({ data: { id: 1 } }),
        listReviewComments: vi.fn().mockResolvedValue({ data: [] }),
        get: vi.fn().mockResolvedValue({ data: { mergeable: true } }),
      },
      repos: {
        getCombinedStatusForRef: vi.fn().mockResolvedValue({ data: { state: 'success' } }),
      },
    },
  }

  const config: ReviewFlowConfig = {
    timerManager: mockTimerManager,
    dispatchEngine: mockDispatchEngine,
    slackService: mockSlackService,
    messageBuilder: mockMessageBuilder,
    octokit: mockOctokit,
  }

  return {
    config,
    mockTimerManager,
    mockDispatchEngine,
    mockSlackService,
    mockMessageBuilder,
    mockOctokit,
    timerCallbacks,
  }
}

const PR_URL = 'https://github.com/owner/repo/pull/42'
const REPO = 'owner/repo'

describe('ReviewFlow', () => {
  let flow: ReviewFlow
  let mocks: ReturnType<typeof createMocks>

  beforeEach(() => {
    vi.clearAllMocks()
    mocks = createMocks()
    flow = new ReviewFlow(mocks.config)
  })

  describe('settle phase', () => {
    it('starts 30-min settle timer on PR assignment', async () => {
      await flow.startReview(PR_URL, REPO)

      expect(mocks.mockTimerManager.createTimer).toHaveBeenCalledWith(
        'settle',
        PR_URL,
        expect.any(Function)
      )
      const state = flow.getReviewState(PR_URL)
      expect(state?.state).toBe('SETTLE_WAIT')
    })

    it('resets timer on new commit to PR', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleNewCommit(PR_URL)

      expect(mocks.mockTimerManager.resetTimer).toHaveBeenCalledWith(`${PR_URL}:settle`)
    })

    it('proceeds to review on timer expiry', async () => {
      await flow.startReview(PR_URL, REPO)

      // Simulate timer expiry via the captured callback
      const callback = mocks.timerCallbacks.get(PR_URL)
      expect(callback).toBeDefined()
      await callback!({
        id: `${PR_URL}:settle`,
        type: 'settle',
        targetId: PR_URL,
        expiresAt: new Date(),
        metadata: {},
        resetCount: 0,
      })

      const state = flow.getReviewState(PR_URL)
      expect(state?.state).toBe('REVIEWING')
      expect(mocks.mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'REVIEW_REQUEST',
          payload: expect.objectContaining({ skill: 'reviewing-external-prs' }),
        }),
        expect.any(String)
      )
    })

    it('cancels review if PR is unassigned', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.cancelReview(PR_URL)

      expect(mocks.mockTimerManager.cancelTimer).toHaveBeenCalledWith(`${PR_URL}:settle`)
      const state = flow.getReviewState(PR_URL)
      expect(state).toBeUndefined()
    })

    it('caps settle at 4 hours', async () => {
      // Simulate starting review with settleStartedAt far in the past
      await flow.startReview(PR_URL, REPO)
      // Manually adjust the internal tracker's settleStartedAt
      const tracker = flow.getReviewState(PR_URL)!
      ;(tracker as { settleStartedAt: number }).settleStartedAt = Date.now() - 14_400_000 // 4 hours ago

      await flow.handleNewCommit(PR_URL)

      // resetTimer should NOT be called because we're at the cap
      expect(mocks.mockTimerManager.resetTimer).not.toHaveBeenCalled()
    })
  })

  describe('pre-review dispatch', () => {
    it('dispatches reviewing-external-prs skill to worker', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleSettleExpiry(PR_URL)

      expect(mocks.mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({ skill: 'reviewing-external-prs' }),
        }),
        expect.any(String)
      )
    })

    it('passes PR URL and repo context', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleSettleExpiry(PR_URL)

      expect(mocks.mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: expect.objectContaining({
            prUrl: PR_URL,
            repo: 'repo',
          }),
        }),
        expect.any(String)
      )
    })

    it('collects review findings from skill output', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/app.ts', line: 10, body: 'Unused import' }),
        createMockReviewFinding({
          index: 1,
          file: 'src/utils.ts',
          line: 20,
          body: 'Missing null check',
        }),
      ]

      await flow.handleFindingsReady(PR_URL, findings)

      const state = flow.getReviewState(PR_URL)
      expect(state?.findings).toHaveLength(2)
      expect(state?.state).toBe('AWAITING_SELECTION')
    })
  })

  describe('Slack findings', () => {
    it('posts compiled findings to Slack via Block Kit', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [createMockReviewFinding({ index: 0 })]
      await flow.handleFindingsReady(PR_URL, findings)

      expect(mocks.mockSlackService.sendReviewFindings).toHaveBeenCalledWith(
        expect.any(Array),
        expect.any(String)
      )
    })

    it('findings message includes numbered comment list with checkboxes', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/a.ts', line: 5, body: 'Fix this' }),
        createMockReviewFinding({ index: 1, file: 'src/b.ts', line: 10, body: 'And this' }),
      ]

      await flow.handleFindingsReady(PR_URL, findings)

      expect(mocks.mockMessageBuilder.buildReviewFindingsMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          prUrl: PR_URL,
          repo: 'repo',
          findings: expect.arrayContaining([
            expect.objectContaining({ index: 0, file: 'src/a.ts' }),
            expect.objectContaining({ index: 1, file: 'src/b.ts' }),
          ]),
        })
      )
    })
  })

  describe('comment posting', () => {
    it('posts selected comments to GitHub review', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/app.ts', line: 10, body: 'Fix import' }),
        createMockReviewFinding({ index: 1, file: 'src/utils.ts', line: 20, body: 'Add check' }),
        createMockReviewFinding({ index: 2, file: 'src/index.ts', line: 30, body: 'Typo' }),
      ]
      await flow.handleFindingsReady(PR_URL, findings)

      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [0, 2],
        eventType: 'COMMENT',
      })
      await flow.handleCommentSelection(callback)

      expect(mocks.mockOctokit.rest.pulls.createReview).toHaveBeenCalledWith(
        expect.objectContaining({
          owner: 'owner',
          repo: 'repo',
          pull_number: 42,
          event: 'COMMENT',
          comments: expect.arrayContaining([
            expect.objectContaining({ path: 'src/app.ts', body: 'Fix import' }),
            expect.objectContaining({ path: 'src/index.ts', body: 'Typo' }),
          ]),
        })
      )
    })

    it('uses selected event type (COMMENT, APPROVE, REQUEST_CHANGES)', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [createMockReviewFinding({ index: 0 })]
      await flow.handleFindingsReady(PR_URL, findings)

      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [0],
        eventType: 'REQUEST_CHANGES',
      })
      await flow.handleCommentSelection(callback)

      expect(mocks.mockOctokit.rest.pulls.createReview).toHaveBeenCalledWith(
        expect.objectContaining({ event: 'REQUEST_CHANGES' })
      )
    })
  })

  describe('re-review', () => {
    it('detects PR re-assignment after author changes', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleReAssignment(PR_URL)

      const state = flow.getReviewState(PR_URL)
      expect(state?.round).toBe(2)
      expect(mocks.mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'RE_REVIEW',
          payload: expect.objectContaining({ skill: 'resolving-comments' }),
        }),
        expect.any(String)
      )
    })

    it('auto-approves with "LGTM!" after 2 rounds + all resolved + CI green', async () => {
      await flow.startReview(PR_URL, REPO)

      // Simulate 2 re-assignments to reach round 3 (round starts at 1)
      await flow.handleReAssignment(PR_URL) // round 2
      await flow.handleReAssignment(PR_URL) // round 3 → triggers auto-approve check

      expect(mocks.mockOctokit.rest.pulls.createReview).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'APPROVE',
          body: 'LGTM!',
        })
      )
    })

    it('escalates after 2 rounds if unresolved threads remain', async () => {
      // Set up unresolved comments
      mocks.mockOctokit.rest.pulls.listReviewComments.mockResolvedValue({
        data: [{ id: 1, body: 'unresolved' }],
      })

      await flow.startReview(PR_URL, REPO)
      await flow.handleReAssignment(PR_URL) // round 2
      await flow.handleReAssignment(PR_URL) // round 3

      const state = flow.getReviewState(PR_URL)
      expect(state?.state).toBe('ESCALATED')
    })

    it('tracks review round count per PR', async () => {
      await flow.startReview(PR_URL, REPO)
      expect(flow.getReviewState(PR_URL)?.round).toBe(1)

      await flow.handleReAssignment(PR_URL)
      expect(flow.getReviewState(PR_URL)?.round).toBe(2)

      await flow.handleReAssignment(PR_URL) // round 3 → auto-approve
      expect(flow.getReviewState(PR_URL)?.round).toBe(3)
    })
  })

  describe('CodeRabbit flow', () => {
    it('simple CodeRabbit issues → terminal branch (no full pipeline)', async () => {
      const coderabbit = new CodeRabbitFlow()
      const issue = createMockGitHubIssue({
        title: 'Fix unused import in utils.ts',
        labels: [{ name: 'coderabbit' }],
      })

      const result = await coderabbit.handleIssue(issue)

      expect(result).toBe('terminal')
    })
  })

  describe('edge cases and boundary conditions', () => {
    it('startReview sets initial state to SETTLE_WAIT', async () => {
      await flow.startReview(PR_URL, REPO)

      const state = flow.getReviewState(PR_URL)
      expect(state?.state).toBe('SETTLE_WAIT')
      expect(state?.round).toBe(1)
      expect(state?.findings).toEqual([])
    })

    it('startReview with invalid PR URL format throws on settle expiry', async () => {
      const badUrl = 'not-a-github-url'
      await flow.startReview(badUrl, REPO)

      // parsePrUrl is called in handleSettleExpiry, not startReview
      await expect(flow.handleSettleExpiry(badUrl)).rejects.toThrow('Invalid PR URL')
    })

    it('handleSettleExpiry transitions state to REVIEWING', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleSettleExpiry(PR_URL)

      const state = flow.getReviewState(PR_URL)
      expect(state?.state).toBe('REVIEWING')
    })

    it('handleSettleExpiry dispatches review with correct event structure', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleSettleExpiry(PR_URL)

      expect(mocks.mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        {
          type: 'REVIEW_REQUEST',
          source: 'github',
          payload: {
            prUrl: PR_URL,
            repo: 'repo',
            skill: 'reviewing-external-prs',
          },
        },
        expect.any(String)
      )
    })

    it('handleSettleExpiry does nothing for unknown PR URL', async () => {
      await flow.handleSettleExpiry('https://github.com/owner/repo/pull/999')

      expect(mocks.mockDispatchEngine.dispatch).not.toHaveBeenCalled()
    })

    it('handleNewCommit resets settle timer via timerId format', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleNewCommit(PR_URL)

      expect(mocks.mockTimerManager.resetTimer).toHaveBeenCalledWith(`${PR_URL}:settle`)
    })

    it('handleNewCommit does nothing for unknown PR URL', async () => {
      await flow.handleNewCommit('https://github.com/owner/repo/pull/999')

      expect(mocks.mockTimerManager.resetTimer).not.toHaveBeenCalled()
    })

    it('cancelReview for non-existent review does nothing', async () => {
      await flow.cancelReview('https://github.com/owner/repo/pull/999')

      expect(mocks.mockTimerManager.cancelTimer).not.toHaveBeenCalled()
    })

    it('cancelReview removes tracker completely', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.cancelReview(PR_URL)

      expect(flow.getReviewState(PR_URL)).toBeUndefined()
    })

    it('handleReAssignment does nothing for unknown PR', async () => {
      await flow.handleReAssignment('https://github.com/owner/repo/pull/999')

      expect(mocks.mockDispatchEngine.dispatch).not.toHaveBeenCalled()
    })

    it('handleCommentSelection with empty selection posts review with no comments', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/a.ts', line: 5, body: 'Fix this' }),
        createMockReviewFinding({ index: 1, file: 'src/b.ts', line: 10, body: 'And this' }),
      ]
      await flow.handleFindingsReady(PR_URL, findings)

      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [],
        eventType: 'COMMENT',
      })
      await flow.handleCommentSelection(callback)

      expect(mocks.mockOctokit.rest.pulls.createReview).toHaveBeenCalledWith(
        expect.objectContaining({
          comments: [],
        })
      )
    })

    it('handleCommentSelection with all findings selected', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/a.ts', line: 5, body: 'Comment 1' }),
        createMockReviewFinding({ index: 1, file: 'src/b.ts', line: 10, body: 'Comment 2' }),
        createMockReviewFinding({ index: 2, file: 'src/c.ts', line: 15, body: 'Comment 3' }),
      ]
      await flow.handleFindingsReady(PR_URL, findings)

      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [0, 1, 2],
        eventType: 'REQUEST_CHANGES',
      })
      await flow.handleCommentSelection(callback)

      expect(mocks.mockOctokit.rest.pulls.createReview).toHaveBeenCalledWith(
        expect.objectContaining({
          comments: [
            { path: 'src/a.ts', position: 5, body: 'Comment 1' },
            { path: 'src/b.ts', position: 10, body: 'Comment 2' },
            { path: 'src/c.ts', position: 15, body: 'Comment 3' },
          ],
        })
      )
    })

    it('handleCommentSelection for unknown PR does nothing', async () => {
      const callback = createMockReviewSelectionCallback({
        prUrl: 'https://github.com/owner/repo/pull/999',
        selectedIndices: [0],
        eventType: 'COMMENT',
      })
      await flow.handleCommentSelection(callback)

      expect(mocks.mockOctokit.rest.pulls.createReview).not.toHaveBeenCalled()
    })

    it('handleFindingsReady with no findings still sends Slack message', async () => {
      await flow.startReview(PR_URL, REPO)
      await flow.handleFindingsReady(PR_URL, [])

      expect(mocks.mockMessageBuilder.buildReviewFindingsMessage).toHaveBeenCalledWith(
        expect.objectContaining({ findings: [] })
      )
      expect(mocks.mockSlackService.sendReviewFindings).toHaveBeenCalled()
      expect(flow.getReviewState(PR_URL)?.state).toBe('AWAITING_SELECTION')
    })

    it('handleFindingsReady with many findings stores all of them', async () => {
      await flow.startReview(PR_URL, REPO)

      const findings = Array.from({ length: 50 }, (_, i) =>
        createMockReviewFinding({
          index: i,
          file: `src/file-${i}.ts`,
          line: i + 1,
          body: `Finding ${i}`,
        })
      )
      await flow.handleFindingsReady(PR_URL, findings)

      const state = flow.getReviewState(PR_URL)
      expect(state?.findings).toHaveLength(50)
      expect(state?.state).toBe('AWAITING_SELECTION')
    })

    it('handleFindingsReady for unknown PR does nothing', async () => {
      await flow.handleFindingsReady('https://github.com/owner/repo/pull/999', [])

      expect(mocks.mockSlackService.sendReviewFindings).not.toHaveBeenCalled()
    })

    it('complete review lifecycle: start → settle → findings → select → done', async () => {
      // Start
      await flow.startReview(PR_URL, REPO)
      expect(flow.getReviewState(PR_URL)?.state).toBe('SETTLE_WAIT')

      // Settle expires
      await flow.handleSettleExpiry(PR_URL)
      expect(flow.getReviewState(PR_URL)?.state).toBe('REVIEWING')

      // Findings come back
      const findings = [
        createMockReviewFinding({ index: 0, file: 'src/app.ts', line: 1, body: 'Fix' }),
      ]
      await flow.handleFindingsReady(PR_URL, findings)
      expect(flow.getReviewState(PR_URL)?.state).toBe('AWAITING_SELECTION')

      // User selects comments
      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [0],
        eventType: 'COMMENT',
      })
      await flow.handleCommentSelection(callback)
      expect(flow.getReviewState(PR_URL)?.state).toBe('DONE')
    })

    it('concurrent reviews for different PRs are tracked independently', async () => {
      const PR_URL_2 = 'https://github.com/owner/repo/pull/99'

      await flow.startReview(PR_URL, REPO)
      await flow.startReview(PR_URL_2, REPO)

      expect(flow.getReviewState(PR_URL)?.state).toBe('SETTLE_WAIT')
      expect(flow.getReviewState(PR_URL_2)?.state).toBe('SETTLE_WAIT')

      // Expire only the first
      await flow.handleSettleExpiry(PR_URL)
      expect(flow.getReviewState(PR_URL)?.state).toBe('REVIEWING')
      expect(flow.getReviewState(PR_URL_2)?.state).toBe('SETTLE_WAIT')
    })

    it('handleReAssignment escalates after max rounds with unresolved + CI red', async () => {
      mocks.mockOctokit.rest.pulls.listReviewComments.mockResolvedValue({
        data: [{ id: 1 }],
      })
      mocks.mockOctokit.rest.repos.getCombinedStatusForRef.mockResolvedValue({
        data: { state: 'failure' },
      })

      await flow.startReview(PR_URL, REPO)
      await flow.handleReAssignment(PR_URL) // round 2
      await flow.handleReAssignment(PR_URL) // round 3 → escalate

      expect(flow.getReviewState(PR_URL)?.state).toBe('ESCALATED')
      expect(mocks.mockOctokit.rest.pulls.createReview).not.toHaveBeenCalledWith(
        expect.objectContaining({ event: 'APPROVE' })
      )
    })

    it('handleCommentSelection sets state to DONE after posting', async () => {
      await flow.startReview(PR_URL, REPO)
      const findings = [createMockReviewFinding({ index: 0 })]
      await flow.handleFindingsReady(PR_URL, findings)

      const callback = createMockReviewSelectionCallback({
        prUrl: PR_URL,
        selectedIndices: [0],
        eventType: 'APPROVE',
      })
      await flow.handleCommentSelection(callback)

      expect(flow.getReviewState(PR_URL)?.state).toBe('DONE')
    })
  })
})
