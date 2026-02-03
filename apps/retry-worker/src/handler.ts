import type { Pool } from 'pg';
import { createLogger } from '@pipeline/logger';
import { sendSlackAlert } from './slack.js';
import { getTopicForAction, republish, type DLQMessage } from './republisher.js';

const logger = createLogger({ service: 'retry-worker' });

export type { DLQMessage };

const MAX_RETRIES = 5;
const BASE_BACKOFF_SECONDS = 60;
const MAX_BACKOFF_SECONDS = 3600; // 1 hour

function calculateBackoff(retryCount: number): number {
  const backoff = BASE_BACKOFF_SECONDS * Math.pow(2, retryCount);
  return Math.min(backoff, MAX_BACKOFF_SECONDS);
}

export async function handleDLQMessage(
  pool: Pool,
  message: DLQMessage
): Promise<void> {
  const { ticket_id, action, queue_item_id, error } = message;
  const retryCount = message.retry_count ?? 0;

  logger.info({ ticketId: ticket_id, action, retryCount }, 'Processing DLQ message');

  if (retryCount >= MAX_RETRIES) {
    logger.warn({ ticketId: ticket_id, action, retryCount }, 'Max retries exceeded');

    const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;
    if (slackWebhookUrl) {
      await sendSlackAlert(slackWebhookUrl, {
        ticket_id,
        action,
        error: error ?? 'Unknown error',
        retry_count: retryCount,
      });
    }

    if (queue_item_id) {
      await pool.query(
        `UPDATE sync_queue SET status = 'DEAD', updated_at = NOW() WHERE id = $1`,
        [queue_item_id]
      );
      logger.info({ queueItemId: queue_item_id }, 'Updated sync_queue item to DEAD');
    }

    return;
  }

  const topicName = getTopicForAction(action);
  if (!topicName) {
    logger.error({ action }, 'Unknown action, cannot republish');
    return;
  }

  const backoffSeconds = calculateBackoff(retryCount);
  logger.info(
    { ticketId: ticket_id, backoffSeconds, nextRetry: retryCount + 1 },
    'Scheduling retry'
  );

  const updatedMessage: DLQMessage = {
    ...message,
    retry_count: retryCount + 1,
  };

  const messageId = await republish(updatedMessage, topicName);
  logger.info({ messageId, topicName }, 'Republished message');

  await pool.query(
    `INSERT INTO sync_log (ticket_id, action, result, message, created_at)
     VALUES ($1, $2, 'retry', $3, NOW())`,
    [
      ticket_id,
      action,
      JSON.stringify({
        retry_count: retryCount + 1,
        backoff_seconds: backoffSeconds,
        message_id: messageId,
      }),
    ]
  );
}
