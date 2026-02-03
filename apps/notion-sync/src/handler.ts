import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { createLogger } from '@pipeline/logger';
import { waitForToken } from './rate-limiter.js';
import { updatePageStatus, updatePagePRUrl, markPageDone } from './notion.js';
import { logSync } from './sync-logger.js';

const logger = createLogger({ service: 'notion-sync' });

export interface SyncMessage {
  ticketId: string;
  notionPageId: string;
  action: 'update_status' | 'update_pr_url' | 'mark_done';
  payload: {
    status?: string;
    prUrl?: string;
  };
  idempotencyKey: string;
  queueItemId?: string;
}

export interface SyncResult {
  success: boolean;
  error?: string;
}

export async function handleNotionSync(
  pool: Pool,
  redis: Redis,
  message: SyncMessage
): Promise<SyncResult> {
  const startTime = Date.now();
  const { ticketId, notionPageId, action, payload, idempotencyKey, queueItemId } = message;

  try {
    const { rows: idempotencyCheck } = await pool.query<{ check_idempotency: boolean }>(
      'SELECT check_idempotency($1) as check_idempotency',
      [idempotencyKey]
    );

    if (idempotencyCheck[0]?.check_idempotency) {
      logger.info({ idempotencyKey, ticketId }, 'Skipping duplicate sync request');
      return { success: true };
    }

    await waitForToken(redis);

    let result;
    switch (action) {
      case 'update_status':
        if (!payload.status) {
          throw new Error('Status is required for update_status action');
        }
        result = await updatePageStatus(notionPageId, payload.status);
        break;

      case 'update_pr_url':
        if (!payload.prUrl) {
          throw new Error('PR URL is required for update_pr_url action');
        }
        result = await updatePagePRUrl(notionPageId, payload.prUrl);
        break;

      case 'mark_done':
        result = await markPageDone(notionPageId);
        break;

      default:
        throw new Error(`Unknown action: ${action}`);
    }

    const durationMs = Date.now() - startTime;

    await logSync(pool, {
      ticketId,
      queueItemId,
      action,
      source: 'notion-sync-worker',
      requestPayload: { notionPageId, action, payload },
      responsePayload: { success: result.success, error: result.error },
      result: result.success ? 'SUCCESS' : 'FAILURE',
      errorDetails: result.error,
      durationMs,
    });

    if (result.success) {
      await pool.query(
        `UPDATE tickets 
         SET notion_synced_at = NOW(), notion_sync_error = NULL 
         WHERE id = $1`,
        [ticketId]
      );
    } else {
      await pool.query(
        `UPDATE tickets 
         SET notion_sync_error = $1 
         WHERE id = $2`,
        [result.error, ticketId]
      );
    }

    return {
      success: result.success,
      error: result.error,
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';

    await logSync(pool, {
      ticketId,
      queueItemId,
      action,
      source: 'notion-sync-worker',
      requestPayload: { notionPageId, action, payload },
      result: 'FAILURE',
      errorDetails: errorMessage,
      durationMs,
    });

    await pool.query(
      `UPDATE tickets 
       SET notion_sync_error = $1 
       WHERE id = $2`,
      [errorMessage, ticketId]
    );

    return {
      success: false,
      error: errorMessage,
    };
  }
}
