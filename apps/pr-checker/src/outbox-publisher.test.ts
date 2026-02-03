import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  mapOutboxAction,
  mapStateToNotionStatus,
  transformPayload,
  publishPendingOutbox,
} from './outbox-publisher.js'
import type { Pool, PoolClient } from 'pg'

vi.mock('@google-cloud/pubsub', () => ({
  PubSub: vi.fn().mockImplementation(() => ({
    topic: vi.fn().mockReturnValue({
      publishMessage: vi.fn().mockResolvedValue('message-id'),
    }),
  })),
}))

describe('mapOutboxAction', () => {
  it('maps UPDATE_NOTION_STATUS to update_status', () => {
    expect(mapOutboxAction('UPDATE_NOTION_STATUS')).toBe('update_status')
  })

  it('maps UPDATE_PR_URL to update_pr_url', () => {
    expect(mapOutboxAction('UPDATE_PR_URL')).toBe('update_pr_url')
  })

  it('maps MARK_DONE to mark_done', () => {
    expect(mapOutboxAction('MARK_DONE')).toBe('mark_done')
  })

  it('throws on unknown action', () => {
    expect(() => mapOutboxAction('UNKNOWN')).toThrow('Unknown outbox action: UNKNOWN')
  })
})

describe('mapStateToNotionStatus', () => {
  it('maps TICKET_CREATED to To Do', () => {
    expect(mapStateToNotionStatus('TICKET_CREATED')).toBe('To Do')
  })

  it('maps PLANNING to In Progress', () => {
    expect(mapStateToNotionStatus('PLANNING')).toBe('In Progress')
  })

  it('maps IMPLEMENTING to In Progress', () => {
    expect(mapStateToNotionStatus('IMPLEMENTING')).toBe('In Progress')
  })

  it('maps PR_CREATED to In Review', () => {
    expect(mapStateToNotionStatus('PR_CREATED')).toBe('In Review')
  })

  it('maps DONE to Done', () => {
    expect(mapStateToNotionStatus('DONE')).toBe('Done')
  })

  it('maps ABANDONED to Cancelled', () => {
    expect(mapStateToNotionStatus('ABANDONED')).toBe('Cancelled')
  })

  it('throws on unknown state', () => {
    expect(() => mapStateToNotionStatus('UNKNOWN')).toThrow('Unknown pipeline state: UNKNOWN')
  })
})

describe('transformPayload', () => {
  describe('UPDATE_NOTION_STATUS', () => {
    it('transforms payload with state to status', () => {
      const result = transformPayload('UPDATE_NOTION_STATUS', { state: 'DONE' })
      expect(result).toEqual({ status: 'Done' })
    })

    it('transforms PR_CREATED state to In Review', () => {
      const result = transformPayload('UPDATE_NOTION_STATUS', { state: 'PR_CREATED' })
      expect(result).toEqual({ status: 'In Review' })
    })

    it('throws when state is missing', () => {
      expect(() => transformPayload('UPDATE_NOTION_STATUS', {})).toThrow(
        'Missing state in UPDATE_NOTION_STATUS payload'
      )
    })
  })

  describe('UPDATE_PR_URL', () => {
    it('passes through prUrl', () => {
      const result = transformPayload('UPDATE_PR_URL', {
        prUrl: 'https://github.com/org/repo/pull/42',
      })
      expect(result).toEqual({ prUrl: 'https://github.com/org/repo/pull/42' })
    })

    it('throws when prUrl is missing', () => {
      expect(() => transformPayload('UPDATE_PR_URL', {})).toThrow(
        'Missing prUrl in UPDATE_PR_URL payload'
      )
    })
  })

  describe('MARK_DONE', () => {
    it('returns empty object', () => {
      const result = transformPayload('MARK_DONE', {})
      expect(result).toEqual({})
    })
  })

  it('throws on unknown action', () => {
    expect(() => transformPayload('UNKNOWN', {})).toThrow(
      'Unknown action for payload transformation: UNKNOWN'
    )
  })
})

describe('publishPendingOutbox', () => {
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

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns zeros when outbox is empty', async () => {
    const mockClient = createMockPoolClient()
    const mockPool = createMockPool(mockClient)

    const result = await publishPendingOutbox(mockPool)

    expect(result).toEqual({ published: 0, skipped: 0 })
  })

  it('skips tickets without notion_page_id', async () => {
    const mockClient = createMockPoolClient()
    mockClient.query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'outbox-1',
            ticket_id: 'ticket-1',
            action: 'UPDATE_NOTION_STATUS',
            payload: { state: 'DONE' },
            idempotency_key: 'key-1',
            notion_page_id: null,
          },
        ],
      })
      .mockResolvedValue({ rows: [] })

    const mockPool = createMockPool(mockClient)

    const result = await publishPendingOutbox(mockPool)

    expect(result).toEqual({ published: 0, skipped: 1 })
  })

  it('publishes messages with correct format', async () => {
    const mockPublishMessage = vi.fn().mockResolvedValue('message-id')

    vi.doMock('@google-cloud/pubsub', () => ({
      PubSub: vi.fn().mockImplementation(() => ({
        topic: vi.fn().mockReturnValue({
          publishMessage: mockPublishMessage,
        }),
      })),
    }))

    const mockClient = createMockPoolClient()
    mockClient.query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'outbox-1',
            ticket_id: 'ticket-1',
            action: 'UPDATE_NOTION_STATUS',
            payload: { state: 'DONE' },
            idempotency_key: 'pr-check:ticket-1:DONE:123456',
            notion_page_id: 'notion-page-abc123',
          },
        ],
      })
      .mockResolvedValue({ rows: [] })

    const mockPool = createMockPool(mockClient)

    const result = await publishPendingOutbox(mockPool)

    expect(result.published).toBe(1)
    expect(result.skipped).toBe(0)
  })

  it('counts both published and skipped items', async () => {
    const mockClient = createMockPoolClient()
    mockClient.query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'outbox-1',
            ticket_id: 'ticket-1',
            action: 'UPDATE_NOTION_STATUS',
            payload: { state: 'DONE' },
            idempotency_key: 'key-1',
            notion_page_id: 'notion-page-abc123',
          },
          {
            id: 'outbox-2',
            ticket_id: 'ticket-2',
            action: 'UPDATE_NOTION_STATUS',
            payload: { state: 'PR_CREATED' },
            idempotency_key: 'key-2',
            notion_page_id: null,
          },
        ],
      })
      .mockResolvedValue({ rows: [] })

    const mockPool = createMockPool(mockClient)

    const result = await publishPendingOutbox(mockPool)

    expect(result.published).toBe(1)
    expect(result.skipped).toBe(1)
  })
})
