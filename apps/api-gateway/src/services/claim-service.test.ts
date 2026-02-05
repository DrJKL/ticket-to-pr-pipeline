import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Pool, QueryResult, QueryResultRow } from 'pg'
import type { Ticket } from '@pipeline/shared'

function mockQueryResult<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return {
    rows,
    rowCount: rows.length,
    command: 'SELECT',
    oid: 0,
    fields: [],
  }
}

const mockTicket: Ticket = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  notion_page_id: 'notion-page-123',
  github_issue_url: null,
  github_issue_id: null,
  github_issue_repo: null,
  state: 'INTAKE',
  previous_state: null,
  state_changed_at: new Date(),
  title: 'Test Ticket',
  source: 'notion',
  github_pr_url: null,
  github_pr_number: null,
  github_repo: null,
  notion_status: null,
  notion_synced_at: null,
  notion_sync_error: null,
  agent_vm_id: 'agent-123',
  origin_context: null,
  last_context: null,
  created_at: new Date(),
  updated_at: new Date(),
  completed_at: null,
  metadata: {},
  locked_by: 'agent-123',
  locked_at: new Date(),
  lock_expires_at: new Date(Date.now() + 30 * 60 * 1000),
  branch: 'ticket/test-ticket',
  working_repo: null,
}

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(),
}))

import { getPool } from '@pipeline/db'
import {
  claimTicket,
  heartbeatTicketLock,
  releaseTicketLock,
  getTicketLockInfo,
} from './claim-service.js'

describe('claim-service', () => {
  let mockPool: {
    query: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    mockPool = {
      query: vi.fn(),
    }
    vi.mocked(getPool).mockReturnValue(mockPool as unknown as Pool)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('claimTicket', () => {
    it('calls claim_ticket function with default parameters', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await claimTicket({ agentId: 'agent-abc' })

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('claim_ticket'),
        expect.arrayContaining(['agent-abc'])
      )
    })

    it('passes preferred states when provided', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await claimTicket({
        agentId: 'agent-123',
        preferredStates: ['INTAKE', 'RESEARCH'],
      })

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining([['INTAKE', 'RESEARCH']])
      )
    })

    it('passes lease duration when provided', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await claimTicket({
        agentId: 'agent-123',
        leaseDuration: '1 hour',
      })

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['1 hour'])
      )
    })

    it('returns ticket and lease expires when found', async () => {
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000)
      const ticketWithLock = { ...mockTicket, lock_expires_at: expiresAt }

      mockPool.query.mockResolvedValue({
        rows: [ticketWithLock],
        rowCount: 1,
      } as QueryResult)

      const result = await claimTicket({ agentId: 'agent-123' })

      expect(result.ticket).toBeDefined()
      expect(result.leaseExpiresAt).toEqual(expiresAt)
    })

    it('returns null ticket when none available', async () => {
      mockPool.query.mockResolvedValue(mockQueryResult([]))

      const result = await claimTicket({ agentId: 'agent-123' })

      expect(result.ticket).toBeNull()
      expect(result.leaseExpiresAt).toBeNull()
    })
  })

  describe('heartbeatTicketLock', () => {
    it('calls heartbeat_ticket_lock function', async () => {
      const newExpires = new Date(Date.now() + 30 * 60 * 1000)
      mockPool.query.mockResolvedValue({
        rows: [{ success: true, new_expires_at: newExpires, error_message: null }],
        rowCount: 1,
      } as QueryResult)

      await heartbeatTicketLock('ticket-id', 'agent-123')

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('heartbeat_ticket_lock'),
        expect.arrayContaining(['ticket-id', 'agent-123'])
      )
    })

    it('returns success with new expiration time', async () => {
      const newExpires = new Date(Date.now() + 30 * 60 * 1000)
      mockPool.query.mockResolvedValue({
        rows: [{ success: true, new_expires_at: newExpires, error_message: null }],
        rowCount: 1,
      } as QueryResult)

      const result = await heartbeatTicketLock('ticket-id', 'agent-123')

      expect(result.success).toBe(true)
      expect(result.newExpiresAt).toEqual(newExpires)
      expect(result.errorMessage).toBeNull()
    })

    it('returns failure when lock not held', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: false, new_expires_at: null, error_message: 'Lock not held by agent' }],
        rowCount: 1,
      } as QueryResult)

      const result = await heartbeatTicketLock('ticket-id', 'wrong-agent')

      expect(result.success).toBe(false)
      expect(result.errorMessage).toContain('Lock not held')
    })

    it('passes custom extension when provided', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: true, new_expires_at: new Date(), error_message: null }],
        rowCount: 1,
      } as QueryResult)

      await heartbeatTicketLock('ticket-id', 'agent-123', '1 hour')

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['1 hour'])
      )
    })
  })

  describe('releaseTicketLock', () => {
    it('calls release_ticket_lock function', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: true, error_message: null }],
        rowCount: 1,
      } as QueryResult)

      await releaseTicketLock('ticket-id', 'agent-123')

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('release_ticket_lock'),
        expect.arrayContaining(['ticket-id', 'agent-123'])
      )
    })

    it('returns success when lock released', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: true, error_message: null }],
        rowCount: 1,
      } as QueryResult)

      const result = await releaseTicketLock('ticket-id', 'agent-123')

      expect(result.success).toBe(true)
      expect(result.errorMessage).toBeNull()
    })

    it('returns failure when lock held by different agent', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: false, error_message: 'Lock held by different agent: other-agent' }],
        rowCount: 1,
      } as QueryResult)

      const result = await releaseTicketLock('ticket-id', 'wrong-agent')

      expect(result.success).toBe(false)
      expect(result.errorMessage).toContain('different agent')
    })
  })

  describe('getTicketLockInfo', () => {
    it('returns lock info for existing ticket', async () => {
      const lockedAt = new Date()
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000)

      mockPool.query.mockResolvedValue({
        rows: [{ locked_by: 'agent-123', locked_at: lockedAt, lock_expires_at: expiresAt }],
        rowCount: 1,
      } as QueryResult)

      const result = await getTicketLockInfo('ticket-id')

      expect(result).not.toBeNull()
      expect(result!.lockedBy).toBe('agent-123')
      expect(result!.lockedAt).toEqual(lockedAt)
      expect(result!.lockExpiresAt).toEqual(expiresAt)
      expect(result!.isLocked).toBe(true)
    })

    it('returns null for non-existent ticket', async () => {
      mockPool.query.mockResolvedValue(mockQueryResult([]))

      const result = await getTicketLockInfo('nonexistent')

      expect(result).toBeNull()
    })

    it('returns isLocked false when lock expired', async () => {
      const lockedAt = new Date(Date.now() - 60 * 60 * 1000)
      const expiresAt = new Date(Date.now() - 30 * 60 * 1000)

      mockPool.query.mockResolvedValue({
        rows: [{ locked_by: 'agent-123', locked_at: lockedAt, lock_expires_at: expiresAt }],
        rowCount: 1,
      } as QueryResult)

      const result = await getTicketLockInfo('ticket-id')

      expect(result!.isLocked).toBe(false)
    })

    it('returns isLocked false when no lock', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ locked_by: null, locked_at: null, lock_expires_at: null }],
        rowCount: 1,
      } as QueryResult)

      const result = await getTicketLockInfo('ticket-id')

      expect(result!.isLocked).toBe(false)
    })
  })
})
