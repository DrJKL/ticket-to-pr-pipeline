import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockMaintenanceCheckResult, createMockDispatchResult } from '@pipeline/shared'
import type { MaintenanceCheckResult, MaintenanceIssue } from '../types.js'
import { MaintenanceLoop } from './maintenance-loop.js'
import type { PRChecker } from './pr-checker.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

function createMockPRChecker(): { checkPR: ReturnType<typeof vi.fn> } {
  return { checkPR: vi.fn() }
}

function createMockDispatchEngine(): { dispatch: ReturnType<typeof vi.fn> } {
  return { dispatch: vi.fn().mockResolvedValue(createMockDispatchResult({ success: true })) }
}

function createMockSlackService(): {
  threadReply: ReturnType<typeof vi.fn>
  sendEscalation: ReturnType<typeof vi.fn>
} {
  return {
    threadReply: vi.fn().mockResolvedValue(undefined),
    sendEscalation: vi.fn().mockResolvedValue(undefined),
  }
}

const PR_URL = 'https://github.com/owner/repo/pull/42'
const PIPELINE_RUN_ID = 'run-123'

describe('MaintenanceLoop', () => {
  let mockPRChecker: ReturnType<typeof createMockPRChecker>
  let mockDispatchEngine: ReturnType<typeof createMockDispatchEngine>
  let mockSlackService: ReturnType<typeof createMockSlackService>
  let loop: MaintenanceLoop

  beforeEach(() => {
    vi.clearAllMocks()
    mockPRChecker = createMockPRChecker()
    mockDispatchEngine = createMockDispatchEngine()
    mockSlackService = createMockSlackService()
    loop = new MaintenanceLoop({
      prChecker: mockPRChecker as unknown as PRChecker,
      dispatchEngine: mockDispatchEngine,
      slackService: mockSlackService,
      maxCycles: 3,
    })
  })

  describe('checkPR', () => {
    it('checks merge conflicts via GitHub API', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: true,
          issues: [{ type: 'conflict', fixable: true, details: { mergeable_state: 'dirty' } }],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'rebase', prUrl: PR_URL }),
        PIPELINE_RUN_ID,
      )
    })

    it('checks CI status via GitHub API (status checks)', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          ciStatus: 'failing',
          issues: [
            {
              type: 'ci_failure',
              fixable: true,
              details: { statuses: [{ context: 'ci/test', target_url: 'https://ci.example.com' }] },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker', prUrl: PR_URL }),
        PIPELINE_RUN_ID,
      )
    })

    it('checks for new review comments via GitHub API', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          unresolvedComments: 3,
          issues: [
            {
              type: 'review_comment',
              fixable: true,
              details: {
                count: 3,
                comments: [{ id: 1, body: 'Fix this', path: 'src/foo.ts' }],
              },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments', prUrl: PR_URL }),
        PIPELINE_RUN_ID,
      )
    })

    it('returns aggregated issues list', async () => {
      const issues: MaintenanceIssue[] = [
        { type: 'conflict', fixable: true, details: {} },
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
        { type: 'review_comment', fixable: true, details: { count: 2, comments: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // All three issue types should trigger dispatches
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledTimes(3)
    })
  })

  describe('conflict resolution', () => {
    it('dispatches rebase to worker on conflict', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: true,
          issues: [{ type: 'conflict', fixable: true, details: {} }],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        { type: 'rebase', prUrl: PR_URL },
        PIPELINE_RUN_ID,
      )
    })

    it('escalates if rebase fails (conflict in code)', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: true,
          issues: [{ type: 'conflict', fixable: true, details: {} }],
        }),
      )
      mockDispatchEngine.dispatch.mockResolvedValueOnce(
        createMockDispatchResult({ success: false, error: 'Rebase conflict in src/index.ts' }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Rebase failed'),
      )
    })
  })

  describe('CI fix', () => {
    it('dispatches ci-checker skill on CI failure', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          ciStatus: 'failing',
          issues: [
            {
              type: 'ci_failure',
              fixable: true,
              details: { statuses: [{ context: 'ci/test', target_url: null }] },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker' }),
        PIPELINE_RUN_ID,
      )
    })

    it('captures CI failure logs for skill context', async () => {
      const ciStatuses = [
        { context: 'ci/lint', target_url: 'https://ci.example.com/lint' },
        { context: 'ci/test', target_url: 'https://ci.example.com/test' },
      ]
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          ciStatus: 'failing',
          issues: [{ type: 'ci_failure', fixable: true, details: { statuses: ciStatuses } }],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'ci-checker',
          ciLogs: ciStatuses,
        }),
        PIPELINE_RUN_ID,
      )
    })
  })

  describe('review comment resolution', () => {
    it('dispatches resolving-review-comments skill', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          unresolvedComments: 2,
          issues: [
            {
              type: 'review_comment',
              fixable: true,
              details: { count: 2, comments: [{ id: 1, body: 'Fix', path: 'a.ts' }] },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments', prUrl: PR_URL }),
        PIPELINE_RUN_ID,
      )
    })

    it('batches all comment fixes into single push', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          unresolvedComments: 5,
          issues: [
            {
              type: 'review_comment',
              fixable: true,
              details: {
                count: 5,
                comments: [
                  { id: 1, body: 'Fix A', path: 'a.ts' },
                  { id: 2, body: 'Fix B', path: 'b.ts' },
                ],
              },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // Single dispatch with batch: true for all comments
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledTimes(1)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ batch: true }),
        PIPELINE_RUN_ID,
      )
    })
  })

  describe('cycle management', () => {
    it('increments cycle counter after each check', async () => {
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues: [] }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      expect(loop.getState(PR_URL)?.cycleCount).toBe(1)

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      expect(loop.getState(PR_URL)?.cycleCount).toBe(2)
    })

    it('escalates to human after cycle 3', async () => {
      const issues: MaintenanceIssue[] = [
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, ciStatus: 'failing', issues }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 1
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 2
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 3

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Max cycles (3) reached'),
      )
    })

    it('notifies "ready to merge 🚀" when all green + approved', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: false,
          ciStatus: 'passing',
          unresolvedComments: 0,
          isApproved: true,
          issues: [],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.threadReply).toHaveBeenCalledWith(
        PIPELINE_RUN_ID,
        [],
        expect.stringContaining('ready to merge 🚀'),
      )
    })

    it('notifies "ready to merge" only once (dedup)', async () => {
      const readyResult = createMockMaintenanceCheckResult({
        prUrl: PR_URL,
        hasConflicts: false,
        ciStatus: 'passing',
        unresolvedComments: 0,
        isApproved: true,
        issues: [],
      })
      mockPRChecker.checkPR.mockResolvedValue(readyResult)

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.threadReply).toHaveBeenCalledTimes(1)
    })

    it('cancels maintenance on PR merge', async () => {
      const mergedResult = createMockMaintenanceCheckResult({
        prUrl: PR_URL,
        issues: [],
      }) as MaintenanceCheckResult & { prState?: string }
      mergedResult.prState = 'merged'

      mockPRChecker.checkPR.mockResolvedValueOnce(mergedResult)

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
    })

    it('cancels maintenance on PR close', async () => {
      const closedResult = createMockMaintenanceCheckResult({
        prUrl: PR_URL,
        issues: [],
      }) as MaintenanceCheckResult & { prState?: string }
      closedResult.prState = 'closed'

      mockPRChecker.checkPR.mockResolvedValueOnce(closedResult)

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
    })
  })

  describe('escalation', () => {
    it('escalates unfixable issues immediately (don\'t wait for cycle 3)', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [
            { type: 'conflict', fixable: false, details: { reason: 'binary conflict' } },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledTimes(1)
      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Unfixable issues detected'),
      )
      // Should not have tried to dispatch anything
      expect(mockDispatchEngine.dispatch).not.toHaveBeenCalled()
    })

    it('escalation includes summary of all issues', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [
            { type: 'conflict', fixable: false, details: { reason: 'binary file' } },
            { type: 'ci_failure', fixable: false, details: { reason: 'infra down' } },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringMatching(/conflict.*ci_failure/s),
      )
    })
  })

  describe('batched checking', () => {
    it('checks ALL issues per cycle (not just first found)', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: true,
          ciStatus: 'failing',
          unresolvedComments: 3,
          issues: [
            { type: 'conflict', fixable: true, details: {} },
            { type: 'ci_failure', fixable: true, details: { statuses: [] } },
            {
              type: 'review_comment',
              fixable: true,
              details: { count: 3, comments: [] },
            },
          ],
        }),
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // All three issue types should get a dispatch
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledTimes(3)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'rebase' }),
        PIPELINE_RUN_ID,
      )
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker' }),
        PIPELINE_RUN_ID,
      )
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments' }),
        PIPELINE_RUN_ID,
      )
    })
  })
})
