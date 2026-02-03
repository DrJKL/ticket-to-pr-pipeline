import { createLogger } from '@pipeline/logger'
import type { Pool, PoolClient } from 'pg'
import { SlackClient } from './client.js'
import type { InsertNotificationParams, NotificationOutboxRow, SlackNotification } from './types.js'

const logger = createLogger({ service: 'slack-outbox' })

export async function insertNotification(
  client: PoolClient,
  params: InsertNotificationParams
): Promise<string> {
  const { ticketId, type, payload } = params

  const result = await client.query<{ id: string }>(
    `INSERT INTO notification_outbox (ticket_id, notification_type, payload)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [ticketId, type, JSON.stringify(payload)]
  )

  const id = result.rows[0].id
  logger.debug({ notificationId: id, type, ticketId }, 'Notification inserted into outbox')
  return id
}

export interface ProcessOutboxOptions {
  batchSize?: number
  maxRetries?: number
}

export interface ProcessOutboxResult {
  processed: number
  failed: number
}

export async function processNotificationOutbox(
  pool: Pool,
  slackClient: SlackClient,
  options: ProcessOutboxOptions = {}
): Promise<ProcessOutboxResult> {
  const { batchSize = 10, maxRetries = 5 } = options
  const client = await pool.connect()

  try {
    const { rows } = await client.query<NotificationOutboxRow>(
      `SELECT id, ticket_id, notification_type, payload, retry_count
       FROM notification_outbox
       WHERE published = FALSE AND retry_count < $1
       ORDER BY created_at ASC
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [maxRetries, batchSize]
    )

    logger.info({ count: rows.length }, 'Processing notification outbox')

    let processed = 0
    let failed = 0

    for (const row of rows) {
      try {
        const notification: SlackNotification = {
          type: row.notification_type,
          ticketId: row.ticket_id,
          ...(row.payload as Omit<SlackNotification, 'type' | 'ticketId'>),
        }

        const success = await slackClient.send(notification)

        if (success) {
          await client.query(
            `UPDATE notification_outbox
             SET published = TRUE, published_at = NOW()
             WHERE id = $1`,
            [row.id]
          )
          processed++
          logger.debug({ notificationId: row.id }, 'Notification published')
        } else {
          await client.query(
            `UPDATE notification_outbox
             SET retry_count = retry_count + 1, error = 'Webhook failed'
             WHERE id = $1`,
            [row.id]
          )
          failed++
        }
      } catch (err) {
        logger.error({ err, notificationId: row.id }, 'Failed to send notification')
        await client.query(
          `UPDATE notification_outbox
           SET retry_count = retry_count + 1, error = $2
           WHERE id = $1`,
          [row.id, err instanceof Error ? err.message : 'Unknown error']
        )
        failed++
      }
    }

    return { processed, failed }
  } finally {
    client.release()
  }
}
