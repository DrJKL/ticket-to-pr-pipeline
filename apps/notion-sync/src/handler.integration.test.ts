import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleNotionSync, type SyncMessage } from './handler.js';
import type { Pool, QueryResult } from 'pg';
import type { Redis } from 'ioredis';

function createMockPool(overrides: Partial<Pool> = {}): Pool {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    ...overrides,
  } as unknown as Pool;
}

function createMockRedis(): Redis {
  return {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    incr: vi.fn().mockResolvedValue(1),
    expire: vi.fn().mockResolvedValue(1),
    pttl: vi.fn().mockResolvedValue(-1),
  } as unknown as Redis;
}

vi.mock('./rate-limiter.js', () => ({
  waitForToken: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./notion.js', () => ({
  updatePageStatus: vi.fn().mockResolvedValue({ success: true }),
  updatePagePRUrl: vi.fn().mockResolvedValue({ success: true }),
  markPageDone: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('./sync-logger.js', () => ({
  logSync: vi.fn().mockResolvedValue(undefined),
}));

describe('Notion Sync Handler Integration', () => {
  let mockPool: Pool;
  let mockRedis: Redis;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPool = createMockPool({
      query: vi.fn().mockImplementation((query: string) => {
        if (query.includes('check_idempotency')) {
          return Promise.resolve({ rows: [{ check_idempotency: false }] });
        }
        return Promise.resolve({ rows: [] });
      }),
    });
    mockRedis = createMockRedis();
  });

  describe('Pub/Sub message processing', () => {
    it('processes update_status action successfully', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_status',
        payload: { status: 'In Progress' },
        idempotencyKey: 'unique-key-1',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('processes update_pr_url action successfully', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_pr_url',
        payload: { prUrl: 'https://github.com/org/repo/pull/42' },
        idempotencyKey: 'unique-key-2',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(true);
    });

    it('processes mark_done action successfully', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'mark_done',
        payload: {},
        idempotencyKey: 'unique-key-3',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(true);
    });
  });

  describe('Duplicate detection (idempotency)', () => {
    it('skips processing for duplicate requests', async () => {
      mockPool = createMockPool({
        query: vi.fn().mockImplementation((query: string) => {
          if (query.includes('check_idempotency')) {
            return Promise.resolve({ rows: [{ check_idempotency: true }] });
          }
          return Promise.resolve({ rows: [] });
        }),
      });

      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_status',
        payload: { status: 'Done' },
        idempotencyKey: 'duplicate-key',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(true);
    });

    it('processes non-duplicate requests', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_status',
        payload: { status: 'Blocked' },
        idempotencyKey: 'new-unique-key',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(true);
    });
  });

  describe('Error handling', () => {
    it('returns error for missing status in update_status', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_status',
        payload: {},
        idempotencyKey: 'error-key-1',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Status is required');
    });

    it('returns error for missing prUrl in update_pr_url', async () => {
      const message: SyncMessage = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'update_pr_url',
        payload: {},
        idempotencyKey: 'error-key-2',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(false);
      expect(result.error).toContain('PR URL is required');
    });

    it('handles unknown action gracefully', async () => {
      const message = {
        ticketId: 'test-ticket-id',
        notionPageId: 'notion-page-123',
        action: 'unknown_action' as 'update_status',
        payload: {},
        idempotencyKey: 'error-key-3',
      };

      const result = await handleNotionSync(mockPool, mockRedis, message);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Unknown action');
    });
  });
});
