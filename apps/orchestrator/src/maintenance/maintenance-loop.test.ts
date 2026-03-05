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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'rebase', prUrl: PR_URL }),
        PIPELINE_RUN_ID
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker', prUrl: PR_URL }),
        PIPELINE_RUN_ID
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).toHaveBeenCalledWith(PR_URL)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments', prUrl: PR_URL }),
        PIPELINE_RUN_ID
      )
    })

    it('returns aggregated issues list', async () => {
      const issues: MaintenanceIssue[] = [
        { type: 'conflict', fixable: true, details: {} },
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
        { type: 'review_comment', fixable: true, details: { count: 2, comments: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues })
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        { type: 'rebase', prUrl: PR_URL },
        PIPELINE_RUN_ID
      )
    })

    it('escalates if rebase fails (conflict in code)', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          hasConflicts: true,
          issues: [{ type: 'conflict', fixable: true, details: {} }],
        })
      )
      mockDispatchEngine.dispatch.mockResolvedValueOnce(
        createMockDispatchResult({ success: false, error: 'Rebase conflict in src/index.ts' })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Rebase failed')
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker' }),
        PIPELINE_RUN_ID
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'ci-checker',
          ciLogs: ciStatuses,
        }),
        PIPELINE_RUN_ID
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments', prUrl: PR_URL }),
        PIPELINE_RUN_ID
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // Single dispatch with batch: true for all comments
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledTimes(1)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ batch: true }),
        PIPELINE_RUN_ID
      )
    })
  })

  describe('cycle management', () => {
    it('increments cycle counter after each check', async () => {
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues: [] })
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
        createMockMaintenanceCheckResult({ prUrl: PR_URL, ciStatus: 'failing', issues })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 1
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 2
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 3

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Max cycles (3) reached')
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.threadReply).toHaveBeenCalledWith(
        PIPELINE_RUN_ID,
        [],
        expect.stringContaining('ready to merge 🚀')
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
    it("escalates unfixable issues immediately (don't wait for cycle 3)", async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [{ type: 'conflict', fixable: false, details: { reason: 'binary conflict' } }],
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledTimes(1)
      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Unfixable issues detected')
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringMatching(/conflict.*ci_failure/s)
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
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // All three issue types should get a dispatch
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledTimes(3)
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'rebase' }),
        PIPELINE_RUN_ID
      )
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'ci-checker' }),
        PIPELINE_RUN_ID
      )
      expect(mockDispatchEngine.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'resolving-review-comments' }),
        PIPELINE_RUN_ID
      )
    })
  })

  describe('edge cases and failure recovery', () => {
    it('runCycle with no issues and not approved does not notify or escalate', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [],
          isApproved: false,
          ciStatus: 'passing',
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.threadReply).not.toHaveBeenCalled()
      expect(mockSlackService.sendEscalation).not.toHaveBeenCalled()
      expect(mockDispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(loop.getState(PR_URL)?.cycleCount).toBe(1)
    })

    it('runCycle tracks state independently for multiple PRs', async () => {
      const pr1 = 'https://github.com/owner/repo/pull/1'
      const pr2 = 'https://github.com/owner/repo/pull/2'
      const pr3 = 'https://github.com/owner/repo/pull/3'

      mockPRChecker.checkPR.mockResolvedValue(createMockMaintenanceCheckResult({ issues: [] }))

      await loop.runCycle(pr1, 'run-1')
      await loop.runCycle(pr2, 'run-2')
      await loop.runCycle(pr3, 'run-3')

      expect(loop.getState(pr1)?.cycleCount).toBe(1)
      expect(loop.getState(pr2)?.cycleCount).toBe(1)
      expect(loop.getState(pr3)?.cycleCount).toBe(1)
      expect(loop.getState(pr1)?.pipelineRunId).toBe('run-1')
      expect(loop.getState(pr2)?.pipelineRunId).toBe('run-2')
    })

    it('runCycle with many active PRs (10+) processes each independently', async () => {
      mockPRChecker.checkPR.mockResolvedValue(createMockMaintenanceCheckResult({ issues: [] }))

      const prUrls = Array.from({ length: 12 }, (_, i) => `https://github.com/owner/repo/pull/${i}`)

      for (const prUrl of prUrls) {
        await loop.runCycle(prUrl, `run-${prUrl}`)
      }

      for (const prUrl of prUrls) {
        expect(loop.getState(prUrl)?.cycleCount).toBe(1)
      }
    })

    it('cancelMaintenance for non-existent PR is a no-op', async () => {
      await loop.cancelMaintenance('https://github.com/owner/repo/pull/999')

      expect(loop.getState('https://github.com/owner/repo/pull/999')).toBeUndefined()
    })

    it('cancelMaintenance for active PR sets cancelled flag', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues: [] })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      expect(loop.getState(PR_URL)?.cancelled).toBe(false)

      await loop.cancelMaintenance(PR_URL)
      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
    })

    it('cancelled PR skips all checks on subsequent cycles', async () => {
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues: [] })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      await loop.cancelMaintenance(PR_URL)

      mockPRChecker.checkPR.mockClear()
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockPRChecker.checkPR).not.toHaveBeenCalled()
    })

    it('max cycles enforcement — escalates after exactly maxCycles with remaining issues', async () => {
      const issues: MaintenanceIssue[] = [
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, ciStatus: 'failing', issues })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 1
      expect(mockSlackService.sendEscalation).not.toHaveBeenCalled()

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 2
      expect(mockSlackService.sendEscalation).not.toHaveBeenCalled()

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // cycle 3 — should escalate
      expect(mockSlackService.sendEscalation).toHaveBeenCalledTimes(1)
      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Max cycles (3) reached')
      )
    })

    it('max cycles escalation cancels maintenance', async () => {
      const issues: MaintenanceIssue[] = [
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, ciStatus: 'failing', issues })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 1
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 2
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 3 — escalate

      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
    })

    it('does not escalate at max cycles when there are no remaining issues', async () => {
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, issues: [] })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 1
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 2
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID) // 3

      expect(mockSlackService.sendEscalation).not.toHaveBeenCalled()
    })

    it('one PR check failure does not affect other PRs', async () => {
      const pr1 = 'https://github.com/owner/repo/pull/100'
      const pr2 = 'https://github.com/owner/repo/pull/200'

      // PR1 has issues, PR2 is clean
      mockPRChecker.checkPR
        .mockResolvedValueOnce(
          createMockMaintenanceCheckResult({
            prUrl: pr1,
            issues: [{ type: 'conflict', fixable: false, details: {} }],
          })
        )
        .mockResolvedValueOnce(
          createMockMaintenanceCheckResult({
            prUrl: pr2,
            issues: [],
            isApproved: true,
            ciStatus: 'passing',
          })
        )

      await loop.runCycle(pr1, 'run-100')
      await loop.runCycle(pr2, 'run-200')

      // PR1 escalated and cancelled
      expect(loop.getState(pr1)?.cancelled).toBe(true)
      // PR2 is fine and got ready-to-merge notification
      expect(loop.getState(pr2)?.cancelled).toBe(false)
      expect(mockSlackService.threadReply).toHaveBeenCalledWith(
        'run-200',
        [],
        expect.stringContaining('ready to merge')
      )
    })

    it('rebase failure escalation includes error details', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [{ type: 'conflict', fixable: true, details: {} }],
        })
      )
      mockDispatchEngine.dispatch.mockResolvedValueOnce(
        createMockDispatchResult({ success: false, error: 'CONFLICT in package.json' })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Rebase failed')
      )
      // Escalation cancels maintenance
      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
    })

    it('unfixable issues escalate immediately on first cycle', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [{ type: 'conflict', fixable: false, details: { reason: 'binary' } }],
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(loop.getState(PR_URL)?.cycleCount).toBe(0)
      expect(mockDispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(mockSlackService.sendEscalation).toHaveBeenCalledTimes(1)
    })

    it('mixed fixable and unfixable issues — unfixable triggers immediate escalation', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [
            { type: 'ci_failure', fixable: true, details: { statuses: [] } },
            { type: 'conflict', fixable: false, details: { reason: 'binary' } },
          ],
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      // Unfixable issues cause immediate escalation, fixable ones are not dispatched
      expect(mockSlackService.sendEscalation).toHaveBeenCalledTimes(1)
      expect(mockDispatchEngine.dispatch).not.toHaveBeenCalled()
    })

    it('ready-to-merge notification sent only once across many cycles', async () => {
      const readyResult = createMockMaintenanceCheckResult({
        prUrl: PR_URL,
        issues: [],
        isApproved: true,
        ciStatus: 'passing',
      })
      mockPRChecker.checkPR.mockResolvedValue(readyResult)

      for (let i = 0; i < 5; i++) {
        await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      }

      expect(mockSlackService.threadReply).toHaveBeenCalledTimes(1)
      expect(loop.getState(PR_URL)?.readyNotified).toBe(true)
    })

    it('getState returns undefined for unknown PR', () => {
      expect(loop.getState('https://github.com/unknown/pr/pull/1')).toBeUndefined()
    })

    it('getState returns full state object after cycle', async () => {
      mockPRChecker.checkPR.mockResolvedValueOnce(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [{ type: 'ci_failure', fixable: true, details: { statuses: [] } }],
          ciStatus: 'failing',
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      const state = loop.getState(PR_URL)
      expect(state).toBeDefined()
      expect(state!.cycleCount).toBe(1)
      expect(state!.pipelineRunId).toBe(PIPELINE_RUN_ID)
      expect(state!.cancelled).toBe(false)
      expect(state!.readyNotified).toBe(false)
      expect(state!.issues).toHaveLength(1)
    })

    it('cycle count increments for ready-to-merge PRs too', async () => {
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({
          prUrl: PR_URL,
          issues: [],
          isApproved: true,
          ciStatus: 'passing',
        })
      )

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)
      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(loop.getState(PR_URL)?.cycleCount).toBe(2)
    })

    it('custom maxCycles value is respected', async () => {
      const customLoop = new MaintenanceLoop({
        prChecker: mockPRChecker as unknown as PRChecker,
        dispatchEngine: mockDispatchEngine,
        slackService: mockSlackService,
        maxCycles: 1,
      })

      const issues: MaintenanceIssue[] = [
        { type: 'ci_failure', fixable: true, details: { statuses: [] } },
      ]
      mockPRChecker.checkPR.mockResolvedValue(
        createMockMaintenanceCheckResult({ prUrl: PR_URL, ciStatus: 'failing', issues })
      )

      await customLoop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(mockSlackService.sendEscalation).toHaveBeenCalledWith(
        [],
        expect.stringContaining('Max cycles (1) reached')
      )
    })

    it('PR merged during cycle cancels without dispatching fixes', async () => {
      const mergedResult = createMockMaintenanceCheckResult({
        prUrl: PR_URL,
        issues: [{ type: 'ci_failure', fixable: true, details: { statuses: [] } }],
      }) as MaintenanceCheckResult & { prState?: string }
      mergedResult.prState = 'merged'

      mockPRChecker.checkPR.mockResolvedValueOnce(mergedResult)

      await loop.runCycle(PR_URL, PIPELINE_RUN_ID)

      expect(loop.getState(PR_URL)?.cancelled).toBe(true)
      expect(mockDispatchEngine.dispatch).not.toHaveBeenCalled()
      expect(mockSlackService.sendEscalation).not.toHaveBeenCalled()
    })
  })
})
