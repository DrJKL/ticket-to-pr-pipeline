import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Pool, PoolClient } from 'pg'

vi.mock('./github.js', () => ({
  getPRStatus: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
}))

import { handlePRCheck, type PRCheckMessage } from './handler.js'
import { getPRStatus } from './github.js'

const mockGetPRStatus = vi.mocked(getPRStatus)

function createMockPoolClient(): PoolClient {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  } as unknown as PoolClient
}

function createMockPool(client: PoolClient): Pool {
  return {
    connect: vi.fn().mockResolvedValue(client),
    query: vi.fn().mockResolvedValue({ rows: [] }),
  } as unknown as Pool
}

describe('handlePRCheck', () => {
  let mockClient: PoolClient
  let mockPool: Pool

  beforeEach(() => {
    vi.clearAllMocks()
    mockClient = createMockPoolClient()
    mockPool = createMockPool(mockClient)
    mockGetPRStatus.mockResolvedValue({ merged: false, closed: false, mergedAt: null })
  })

  describe('batch mode', () => {
    it('returns zero counts when no tickets in PR_CREATED state', async () => {
      const message: PRCheckMessage = { type: 'batch' }

      const result = await handlePRCheck(mockPool, message)

      expect(result).toEqual({ checked: 0, transitioned: 0 })
      expect(mockClient.release).toHaveBeenCalled()
    })

    it('queries all tickets in PR_CREATED state', async () => {
      const message: PRCheckMessage = { type: 'batch' }

      await handlePRCheck(mockPool, message)

      expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining("state = 'PR_CREATED'"))
    })

    it('checks PR status for each ticket and counts correctly', async () => {
      mockClient.query = vi.fn().mockResolvedValueOnce({
        rows: [
          { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 1, github_pr_url: 'url1' },
          { id: 'ticket-2', github_repo: 'org/repo', github_pr_number: 2, github_pr_url: 'url2' },
        ],
      })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.checked).toBe(2)
      expect(mockGetPRStatus).toHaveBeenCalledTimes(2)
    })
  })

  describe('single mode', () => {
    it('queries specific ticket by ID', async () => {
      const message: PRCheckMessage = { type: 'single', ticketId: 'ticket-123' }

      await handlePRCheck(mockPool, message)

      expect(mockClient.query).toHaveBeenCalledWith(expect.stringContaining('id = $1'), [
        'ticket-123',
      ])
    })

    it('returns zero counts when ticket not found', async () => {
      const message: PRCheckMessage = { type: 'single', ticketId: 'nonexistent' }

      const result = await handlePRCheck(mockPool, message)

      expect(result).toEqual({ checked: 0, transitioned: 0 })
    })
  })

  describe('PR status transitions', () => {
    it('transitions ticket to DONE when PR is merged', async () => {
      mockClient.query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 42, github_pr_url: 'url' },
          ],
        })
        .mockResolvedValue({ rows: [{ success: true, error_message: null }] })

      mockGetPRStatus.mockResolvedValue({
        merged: true,
        closed: true,
        mergedAt: '2024-01-01T00:00:00Z',
      })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.transitioned).toBe(1)
      expect(mockClient.query).toHaveBeenCalledWith('BEGIN')
      expect(mockClient.query).toHaveBeenCalledWith('COMMIT')
    })

    it('transitions ticket to ABANDONED when PR is closed without merge', async () => {
      mockClient.query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 42, github_pr_url: 'url' },
          ],
        })
        .mockResolvedValue({ rows: [{ success: true, error_message: null }] })

      mockGetPRStatus.mockResolvedValue({ merged: false, closed: true, mergedAt: null })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.transitioned).toBe(1)
    })

    it('does not transition when PR is still open', async () => {
      mockClient.query = vi.fn().mockResolvedValueOnce({
        rows: [
          { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 42, github_pr_url: 'url' },
        ],
      })

      mockGetPRStatus.mockResolvedValue({ merged: false, closed: false, mergedAt: null })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.transitioned).toBe(0)
      expect(result.checked).toBe(1)
    })

    it('rolls back on transition error', async () => {
      mockClient.query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 42, github_pr_url: 'url' },
          ],
        })
        .mockResolvedValueOnce({}) // BEGIN
        .mockResolvedValueOnce({ rows: [{ success: false, error_message: 'Invalid transition' }] })

      mockGetPRStatus.mockResolvedValue({
        merged: true,
        closed: true,
        mergedAt: '2024-01-01T00:00:00Z',
      })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.transitioned).toBe(0)
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK')
    })

    it('inserts into sync_outbox on successful transition', async () => {
      mockClient.query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 42, github_pr_url: 'url' },
          ],
        })
        .mockResolvedValue({ rows: [{ success: true, error_message: null }] })

      mockGetPRStatus.mockResolvedValue({ merged: true, closed: true, mergedAt: '2024-01-01' })

      await handlePRCheck(mockPool, { type: 'batch' })

      expect(mockClient.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO sync_outbox'),
        expect.arrayContaining(['ticket-1', 'UPDATE_NOTION_STATUS'])
      )
    })
  })

  describe('error handling', () => {
    it('continues processing other tickets when one fails', async () => {
      mockClient.query = vi
        .fn()
        .mockResolvedValueOnce({
          rows: [
            { id: 'ticket-1', github_repo: 'org/repo', github_pr_number: 1, github_pr_url: 'url1' },
            { id: 'ticket-2', github_repo: 'org/repo', github_pr_number: 2, github_pr_url: 'url2' },
          ],
        })
        .mockResolvedValue({ rows: [{ success: true, error_message: null }] })

      mockGetPRStatus
        .mockRejectedValueOnce(new Error('API error'))
        .mockResolvedValueOnce({ merged: true, closed: true, mergedAt: '2024-01-01' })

      const message: PRCheckMessage = { type: 'batch' }
      const result = await handlePRCheck(mockPool, message)

      expect(result.checked).toBe(2)
      expect(result.transitioned).toBe(1)
    })

    it('always releases client connection', async () => {
      mockClient.query = vi.fn().mockRejectedValue(new Error('DB error'))

      await expect(handlePRCheck(mockPool, { type: 'batch' })).rejects.toThrow('DB error')

      expect(mockClient.release).toHaveBeenCalled()
    })
  })
})
