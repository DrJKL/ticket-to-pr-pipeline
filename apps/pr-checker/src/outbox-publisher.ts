import { PubSub } from '@google-cloud/pubsub';
import type { Pool } from 'pg';
import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'pr-checker' });

const NOTION_SYNC_TOPIC = process.env.NOTION_SYNC_TOPIC || 'notion-sync-requests';

let pubsub: PubSub | null = null;

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub();
  }
  return pubsub;
}

export async function publishPendingOutbox(pool: Pool): Promise<number> {
  const client = await pool.connect();
  try {
    const result = await client.query<{
      id: string;
      ticket_id: string;
      action: string;
      payload: Record<string, unknown>;
    }>(`
      SELECT id, ticket_id, action, payload
      FROM sync_outbox
      WHERE published = FALSE
      ORDER BY created_at
      LIMIT 100
    `);

    if (result.rows.length === 0) {
      return 0;
    }

    const pubsub = getPubSub();
    const topic = pubsub.topic(NOTION_SYNC_TOPIC);

    let publishedCount = 0;

    for (const row of result.rows) {
      try {
        const message = {
          ticketId: row.ticket_id,
          action: row.action,
          payload: row.payload,
          outboxId: row.id,
        };

        await topic.publishMessage({
          json: message,
        });

        await client.query(
          `
          UPDATE sync_outbox
          SET published = TRUE, published_at = NOW()
          WHERE id = $1
        `,
          [row.id]
        );

        publishedCount++;
      } catch (err) {
        logger.error({ err, outboxId: row.id }, 'Failed to publish outbox item');
      }
    }

    return publishedCount;
  } finally {
    client.release();
  }
}
