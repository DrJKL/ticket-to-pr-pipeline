import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Pool } from 'pg'
import type { Redis } from 'ioredis'

vi.mock('./rate-limiter.js', () => ({
  waitForToken: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('./notion.js', () => ({
  updatePageStatus: vi.fn(),
  updatePagePRUrl: vi.fn(),
  markPageDone: vi.fn(),
}))

vi.mock('./sync-logger.js', () => ({
  logSync: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  }),
}))

import { handleNotionSync, type SyncMessage } from './handler.js'
import { waitForToken } from './rate-limiter.js'
import { updatePageStatus, updatePagePRUrl, markPageDone } from './notion.js'
import { logSync } from './sync-logger.js'

const mockUpdatePageStatus = vi.mocked(updatePageStatus)
const mockUpdatePagePRUrl = vi.mocked(updatePagePRUrl)
const mockMarkPageDone = vi.mocked(markPageDone)
const mockWaitForToken = vi.mocked(waitForToken)
const mockLogSync = vi.mocked(logSync)

function createMockPool(): Pool {
  return {
    query: vi.fn().mockResolvedValue({ rows: [{ check_idempotency: false }] }),
  } as unknown as Pool
}

function createMockRedis(): Redis {
  return {} as unknown as Redis
}

describe('handleNotionSync', () => {
  let mockPool: Pool
  let mockRedis: Redis

  beforeEach(() => {
    vi.clearAllMocks()
    mockPool = createMockPool()
    mockRedis = createMockRedis()
    mockUpdatePageStatus.mockResolvedValue({ success: true })
    mockUpdatePagePRUrl.mockResolvedValue({ success: true })
    mockMarkPageDone.mockResolvedValue({ success: true })
  })

  describe('message parsing', () => {
    it('parses update_status action correctly', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'In Progress' },
        idempotencyKey: 'key-1',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockUpdatePageStatus).toHaveBeenCalledWith('page-abc', 'In Progress')
    })

    it('parses update_pr_url action correctly', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_pr_url',
        payload: { prUrl: 'https://github.com/org/repo/pull/42' },
        idempotencyKey: 'key-2',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockUpdatePagePRUrl).toHaveBeenCalledWith(
        'page-abc',
        'https://github.com/org/repo/pull/42'
      )
    })

    it('parses mark_done action correctly', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'mark_done',
        payload: {},
        idempotencyKey: 'key-3',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockMarkPageDone).toHaveBeenCalledWith('page-abc')
    })
  })

  describe('idempotency', () => {
    it('skips duplicate requests', async () => {
      ;(mockPool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [{ check_idempotency: true }],
      })

      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'already-processed',
      }

      const result = await handleNotionSync(mockPool, mockRedis, message)

      expect(result.success).toBe(true)
      expect(mockUpdatePageStatus).not.toHaveBeenCalled()
    })

    it('processes non-duplicate requests', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'In Progress' },
        idempotencyKey: 'new-key',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockUpdatePageStatus).toHaveBeenCalled()
    })
  })

  describe('rate limiting', () => {
    it('waits for rate limit token before making Notion API call', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'key-1',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockWaitForToken).toHaveBeenCalledWith(mockRedis)
      expect(mockUpdatePageStatus).toHaveBeenCalled()
    })
  })

  describe('error handling', () => {
    it('returns error when status is missing for update_status action', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: {},
        idempotencyKey: 'key-1',
      }

      const result = await handleNotionSync(mockPool, mockRedis, message)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Status is required for update_status action')
    })

    it('returns error when prUrl is missing for update_pr_url action', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_pr_url',
        payload: {},
        idempotencyKey: 'key-2',
      }

      const result = await handleNotionSync(mockPool, mockRedis, message)

      expect(result.success).toBe(false)
      expect(result.error).toBe('PR URL is required for update_pr_url action')
    })

    it('returns error for unknown action', async () => {
      const message = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'unknown_action' as SyncMessage['action'],
        payload: {},
        idempotencyKey: 'key-3',
      }

      const result = await handleNotionSync(mockPool, mockRedis, message)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Unknown action: unknown_action')
    })

    it('handles Notion API failures', async () => {
      mockUpdatePageStatus.mockResolvedValue({ success: false, error: 'Notion API error' })

      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'key-1',
      }

      const result = await handleNotionSync(mockPool, mockRedis, message)

      expect(result.success).toBe(false)
      expect(result.error).toBe('Notion API error')
    })
  })

  describe('database updates', () => {
    it('updates ticket with synced_at on success', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'key-1',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('notion_synced_at = NOW()'),
        ['ticket-123']
      )
    })

    it('updates ticket with sync_error on failure', async () => {
      mockUpdatePageStatus.mockResolvedValue({ success: false, error: 'API error' })

      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'key-1',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('notion_sync_error = $1'),
        ['API error', 'ticket-123']
      )
    })

    it('logs sync result', async () => {
      const message: SyncMessage = {
        ticketId: 'ticket-123',
        notionPageId: 'page-abc',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'key-1',
        queueItemId: 'queue-item-1',
      }

      await handleNotionSync(mockPool, mockRedis, message)

      expect(mockLogSync).toHaveBeenCalledWith(
        mockPool,
        expect.objectContaining({
          ticketId: 'ticket-123',
          queueItemId: 'queue-item-1',
          action: 'update_status',
          source: 'notion-sync-worker',
          result: 'SUCCESS',
        })
      )
    })
  })
})
