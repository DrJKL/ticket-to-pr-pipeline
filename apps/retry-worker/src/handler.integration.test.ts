import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Pool } from 'pg';
import { handleDLQMessage, type DLQMessage } from './handler.js';

vi.mock('./republisher.js', () => ({
  getTopicForAction: vi.fn().mockImplementation((action: string) => {
    const map: Record<string, string> = {
      pr_check: 'pr-check-requests',
      update_status: 'notion-sync-requests',
      update_pr_url: 'notion-sync-requests',
      mark_done: 'notion-sync-requests',
    };
    return map[action];
  }),
  republish: vi.fn().mockResolvedValue('mock-message-id'),
}));

vi.mock('./slack.js', () => ({
  sendSlackAlert: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

function createMockPool(overrides: Partial<Pool> = {}): Pool {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    ...overrides,
  } as unknown as Pool;
}

describe('Retry Worker Handler Integration', () => {
  let mockPool: Pool;

  beforeEach(() => {
    vi.clearAllMocks();
    mockPool = createMockPool();
    delete process.env.SLACK_WEBHOOK_URL;
  });

  afterEach(() => {
    delete process.env.SLACK_WEBHOOK_URL;
  });

  describe('Message republishing', () => {
    it('republishes message when retry_count < MAX_RETRIES', async () => {
      const { republish } = await import('./republisher.js');

      const message: DLQMessage = {
        ticket_id: 'ticket-123',
        action: 'pr_check',
        retry_count: 2,
        queue_item_id: 'queue-item-1',
      };

      await handleDLQMessage(mockPool, message);

      expect(republish).toHaveBeenCalledWith(
        expect.objectContaining({
          ticket_id: 'ticket-123',
          action: 'pr_check',
          retry_count: 3,
        }),
        'pr-check-requests'
      );
    });

    it('logs retry to sync_log after republishing', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-456',
        action: 'update_status',
        retry_count: 1,
      };

      await handleDLQMessage(mockPool, message);

      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO sync_log'),
        expect.arrayContaining(['ticket-456', 'update_status', expect.any(String)])
      );
    });

    it('handles first retry when retry_count is undefined', async () => {
      const { republish } = await import('./republisher.js');

      const message: DLQMessage = {
        ticket_id: 'ticket-789',
        action: 'mark_done',
      };

      await handleDLQMessage(mockPool, message);

      expect(republish).toHaveBeenCalledWith(
        expect.objectContaining({
          retry_count: 1,
        }),
        'notion-sync-requests'
      );
    });
  });

  describe('Max retries exceeded', () => {
    it('marks queue item as DEAD when retry_count >= MAX_RETRIES', async () => {
      const { republish } = await import('./republisher.js');

      const message: DLQMessage = {
        ticket_id: 'ticket-dead',
        action: 'pr_check',
        retry_count: 5,
        queue_item_id: 'queue-item-dead',
        error: 'Persistent failure',
      };

      await handleDLQMessage(mockPool, message);

      expect(republish).not.toHaveBeenCalled();
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining("status = 'DEAD'"),
        ['queue-item-dead']
      );
    });

    it('sends Slack alert when SLACK_WEBHOOK_URL is set', async () => {
      const { sendSlackAlert } = await import('./slack.js');
      process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/test';

      const message: DLQMessage = {
        ticket_id: 'ticket-alert',
        action: 'update_status',
        retry_count: 5,
        error: 'API timeout',
      };

      await handleDLQMessage(mockPool, message);

      expect(sendSlackAlert).toHaveBeenCalledWith(
        'https://hooks.slack.com/test',
        expect.objectContaining({
          ticket_id: 'ticket-alert',
          action: 'update_status',
          error: 'API timeout',
          retry_count: 5,
        })
      );
    });

    it('does not send Slack alert when SLACK_WEBHOOK_URL is not set', async () => {
      const { sendSlackAlert } = await import('./slack.js');

      const message: DLQMessage = {
        ticket_id: 'ticket-no-alert',
        action: 'pr_check',
        retry_count: 6,
      };

      await handleDLQMessage(mockPool, message);

      expect(sendSlackAlert).not.toHaveBeenCalled();
    });

    it('does not update sync_queue if queue_item_id is missing', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-no-queue-id',
        action: 'pr_check',
        retry_count: 5,
      };

      await handleDLQMessage(mockPool, message);

      expect(mockPool.query).not.toHaveBeenCalledWith(
        expect.stringContaining('UPDATE sync_queue'),
        expect.anything()
      );
    });
  });

  describe('Error handling', () => {
    it('handles republish failure gracefully', async () => {
      const { republish } = await import('./republisher.js');
      vi.mocked(republish).mockRejectedValueOnce(new Error('Pub/Sub unavailable'));

      const message: DLQMessage = {
        ticket_id: 'ticket-republish-fail',
        action: 'pr_check',
        retry_count: 1,
      };

      await expect(handleDLQMessage(mockPool, message)).rejects.toThrow('Pub/Sub unavailable');
    });

    it('handles database query failure gracefully', async () => {
      mockPool = createMockPool({
        query: vi.fn().mockRejectedValue(new Error('Connection refused')),
      });

      const message: DLQMessage = {
        ticket_id: 'ticket-db-fail',
        action: 'update_status',
        retry_count: 1,
      };

      await expect(handleDLQMessage(mockPool, message)).rejects.toThrow('Connection refused');
    });
  });

  describe('Unknown action', () => {
    it('does not republish for unknown action', async () => {
      const { republish } = await import('./republisher.js');

      const message: DLQMessage = {
        ticket_id: 'ticket-unknown',
        action: 'unknown_action',
        retry_count: 1,
      };

      await handleDLQMessage(mockPool, message);

      expect(republish).not.toHaveBeenCalled();
    });

    it('does not log to sync_log for unknown action', async () => {
      const message: DLQMessage = {
        ticket_id: 'ticket-unknown-2',
        action: 'invalid_action',
        retry_count: 2,
      };

      await handleDLQMessage(mockPool, message);

      expect(mockPool.query).not.toHaveBeenCalled();
    });
  });
});
