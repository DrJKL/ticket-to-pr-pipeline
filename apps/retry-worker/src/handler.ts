import type { Pool } from 'pg';
import { sendSlackAlert } from './slack.js';
import { getTopicForAction, republish, type DLQMessage } from './republisher.js';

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

  console.log(
    `Processing DLQ message: ticket=${ticket_id} action=${action} retry=${retryCount}`
  );

  if (retryCount >= MAX_RETRIES) {
    console.log(`Max retries exceeded for ticket=${ticket_id} action=${action}`);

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
      console.log(`Updated sync_queue item ${queue_item_id} to DEAD`);
    }

    return;
  }

  const topicName = getTopicForAction(action);
  if (!topicName) {
    console.error(`Unknown action: ${action}, cannot republish`);
    return;
  }

  const backoffSeconds = calculateBackoff(retryCount);
  console.log(
    `Scheduling retry for ticket=${ticket_id} in ${backoffSeconds}s (retry ${retryCount + 1})`
  );

  const updatedMessage: DLQMessage = {
    ...message,
    retry_count: retryCount + 1,
  };

  const messageId = await republish(updatedMessage, topicName);
  console.log(`Republished message ${messageId} to topic ${topicName}`);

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
