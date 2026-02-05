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
  locked_by: null,
  locked_at: null,
  lock_expires_at: null,
  branch: 'ticket/test-ticket',
  working_repo: null,
}

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(),
}))

import { getPool } from '@pipeline/db'
import {
  createTicket,
  getTicketById,
  findByNotionId,
  listTickets,
  transitionState,
  setPRCreated,
} from './ticket-service.js'

describe('ticket-service', () => {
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

  describe('createTicket', () => {
    it('generates INSERT with ON CONFLICT for upsert', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await createTicket(
        {
          notion_page_id: 'notion-123',
          title: 'New Ticket',
          source: 'notion',
          metadata: { priority: 'high' },
        },
        'agent-abc'
      )

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO tickets'),
        expect.any(Array)
      )
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('ON CONFLICT'),
        expect.any(Array)
      )
    })

    it('passes correct parameters for insert', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await createTicket(
        {
          notion_page_id: 'notion-xyz',
          title: 'Test Title',
          source: 'github',
          metadata: { key: 'value' },
        },
        'agent-001',
        null // no context
      )

      const callArgs = mockPool.query.mock.calls[0]
      expect(callArgs[1]).toEqual([
        'notion-xyz',
        null,
        null,
        null,
        'Test Title',
        'github',
        'agent-001',
        JSON.stringify({ key: 'value' }),
        null, // context
        'ticket/test-title',
        null,
      ])
    })

    it('handles null title and empty metadata', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await createTicket(
        {
          notion_page_id: 'notion-abc',
          source: 'notion',
        },
        null,
        null // no context
      )

      const callArgs = mockPool.query.mock.calls[0]
      expect(callArgs[1]).toEqual([
        'notion-abc',
        null,
        null,
        null,
        null,
        'notion',
        null,
        JSON.stringify({}),
        null, // context
        'ticket/pending',
        null,
      ])
    })

    it('returns RETURNING clause result', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await createTicket({ notion_page_id: 'test', source: 'notion' }, null)

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('RETURNING *'),
        expect.any(Array)
      )
    })
  })

  describe('getTicketById', () => {
    it('queries by id parameter', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await getTicketById('test-uuid')

      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE id = $1'), [
        'test-uuid',
      ])
    })

    it('returns null when not found', async () => {
      mockPool.query.mockResolvedValue(mockQueryResult([]))

      const result = await getTicketById('nonexistent')

      expect(result).toBeNull()
    })
  })

  describe('findByNotionId', () => {
    it('queries by notion_page_id parameter', async () => {
      mockPool.query.mockResolvedValue({
        rows: [mockTicket],
        rowCount: 1,
      } as QueryResult)

      await findByNotionId('notion-page-xyz')

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE notion_page_id = $1'),
        ['notion-page-xyz']
      )
    })
  })

  describe('listTickets', () => {
    it('applies state filter when provided', async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ count: '5' }], rowCount: 1 } as QueryResult)
        .mockResolvedValueOnce({ rows: [mockTicket], rowCount: 1 } as QueryResult)

      await listTickets({ state: 'IMPLEMENTATION', limit: 10, offset: 0 })

      expect(mockPool.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('state = $1'),
        expect.arrayContaining(['IMPLEMENTATION'])
      )
    })

    it('applies agent_id filter when provided', async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ count: '3' }], rowCount: 1 } as QueryResult)
        .mockResolvedValueOnce({ rows: [mockTicket], rowCount: 1 } as QueryResult)

      await listTickets({ agent_id: 'agent-xyz', limit: 10, offset: 0 })

      expect(mockPool.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('agent_vm_id = $1'),
        expect.arrayContaining(['agent-xyz'])
      )
    })

    it('applies LIMIT and OFFSET', async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ count: '100' }], rowCount: 1 } as QueryResult)
        .mockResolvedValueOnce(mockQueryResult([]))

      await listTickets({ limit: 25, offset: 50 })

      expect(mockPool.query).toHaveBeenNthCalledWith(2, expect.stringContaining('LIMIT'), [25, 50])
    })

    it('returns tickets and total count', async () => {
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ count: '42' }], rowCount: 1 } as QueryResult)
        .mockResolvedValueOnce({
          rows: [mockTicket],
          rowCount: 1,
        } as QueryResult)

      const result = await listTickets({ limit: 10, offset: 0 })

      expect(result).toEqual({
        tickets: [mockTicket],
        total: 42,
      })
    })
  })

  describe('transitionState', () => {
    it('calls transition_state DB function with context', async () => {
      const transitionedTicket = { ...mockTicket, state: 'RESEARCH' as const }
      // First call: transition_state function returns success
      // Second call: getTicketById returns the updated ticket
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ success: true, error_message: null }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [transitionedTicket], rowCount: 1 })

      const context = { hostname: 'test-host', cwd: '/test', repo_path: '/test' }
      await transitionState('uuid-123', 'RESEARCH', 'agent-abc', 'intake complete', context)

      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining('transition_state'), [
        'uuid-123',
        'RESEARCH',
        'api_call',
        'agent-abc',
        JSON.stringify({ reason: 'intake complete' }),
        JSON.stringify(context),
      ])
    })

    it('casts parameters to correct types', async () => {
      const transitionedTicket = { ...mockTicket, state: 'PLANNING' as const }
      mockPool.query
        .mockResolvedValueOnce({ rows: [{ success: true, error_message: null }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [transitionedTicket], rowCount: 1 })

      await transitionState('uuid-123', 'PLANNING', null)

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringMatching(/\$1::uuid.*\$2::text/),
        expect.any(Array)
      )
    })

    it('throws error when ticket not found', async () => {
      mockPool.query.mockResolvedValue({ rows: [], rowCount: 0 })

      await expect(transitionState('nonexistent', 'RESEARCH', null)).rejects.toThrow(
        'Ticket not found or transition failed'
      )
    })

    it('throws error with message from DB function', async () => {
      mockPool.query.mockResolvedValue({
        rows: [{ success: false, error_message: 'Invalid transition from DONE to INTAKE' }],
        rowCount: 1,
      })

      await expect(transitionState('uuid-123', 'INTAKE', null)).rejects.toThrow(
        'Invalid transition from DONE to INTAKE'
      )
    })
  })

  describe('setPRCreated', () => {
    const setupMocksForSetPRCreated = () => {
      const prCreatedTicket = { ...mockTicket, state: 'PR_CREATED' as const }
      mockPool.query
        // First: UPDATE tickets with PR details
        .mockResolvedValueOnce({ rows: [mockTicket], rowCount: 1 } as QueryResult)
        // Second: transition_state function returns success
        .mockResolvedValueOnce({ rows: [{ success: true, error_message: null }], rowCount: 1 })
        // Third: getTicketById returns the updated ticket
        .mockResolvedValueOnce({ rows: [prCreatedTicket], rowCount: 1 })
    }

    describe('PR URL parsing', () => {
      it('extracts repo and PR number from valid URL', async () => {
        setupMocksForSetPRCreated()

        await setPRCreated('ticket-id', 'https://github.com/owner/repo/pull/123', 'agent-xyz')

        expect(mockPool.query).toHaveBeenNthCalledWith(
          1,
          expect.stringContaining('UPDATE tickets'),
          ['https://github.com/owner/repo/pull/123', 'owner/repo', 123, 'ticket-id']
        )
      })

      it('handles repos with multiple path segments', async () => {
        setupMocksForSetPRCreated()

        await setPRCreated('ticket-id', 'https://github.com/some-org/my-repo/pull/456', null)

        expect(mockPool.query).toHaveBeenNthCalledWith(
          1,
          expect.any(String),
          expect.arrayContaining(['some-org/my-repo', 456])
        )
      })

      it('throws error for invalid PR URL format', async () => {
        await expect(
          setPRCreated('ticket-id', 'https://github.com/not-a-pr', null)
        ).rejects.toThrow('Invalid GitHub PR URL format')
      })

      it('throws error for non-GitHub URLs', async () => {
        await expect(
          setPRCreated('ticket-id', 'https://gitlab.com/owner/repo/merge_requests/1', null)
        ).rejects.toThrow('Invalid GitHub PR URL format')
      })

      it('throws error for malformed URLs', async () => {
        await expect(setPRCreated('ticket-id', 'not-a-url', null)).rejects.toThrow(
          'Invalid GitHub PR URL format'
        )
      })
    })

    it('updates ticket with PR details', async () => {
      setupMocksForSetPRCreated()

      await setPRCreated('ticket-123', 'https://github.com/test/project/pull/99', 'agent-abc')

      const updateQuery = mockPool.query.mock.calls[0]
      expect(updateQuery[0]).toContain('github_pr_url = $1')
      expect(updateQuery[0]).toContain('github_repo = $2')
      expect(updateQuery[0]).toContain('github_pr_number = $3')
    })

    it('transitions state to PR_CREATED after update', async () => {
      setupMocksForSetPRCreated()

      await setPRCreated('ticket-id', 'https://github.com/owner/repo/pull/1', 'agent-xyz')

      expect(mockPool.query).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining('transition_state'),
        expect.arrayContaining(['ticket-id', 'PR_CREATED'])
      )
    })

    it('throws error when ticket not found', async () => {
      mockPool.query.mockResolvedValue({ rows: [], rowCount: 0 })

      await expect(
        setPRCreated('nonexistent', 'https://github.com/owner/repo/pull/1', null)
      ).rejects.toThrow('Ticket not found')
    })
  })
})
