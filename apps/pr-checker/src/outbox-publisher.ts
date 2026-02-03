import { PubSub } from '@google-cloud/pubsub'
import type { Pool } from 'pg'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'pr-checker' })

const NOTION_SYNC_TOPIC = process.env.NOTION_SYNC_TOPIC || 'notion-sync-requests'

let pubsub: PubSub | null = null

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub()
  }
  return pubsub
}

type OutboxAction = 'UPDATE_NOTION_STATUS' | 'UPDATE_PR_URL' | 'MARK_DONE'
type SyncAction = 'update_status' | 'update_pr_url' | 'mark_done'

const ACTION_MAP: Record<OutboxAction, SyncAction> = {
  UPDATE_NOTION_STATUS: 'update_status',
  UPDATE_PR_URL: 'update_pr_url',
  MARK_DONE: 'mark_done',
}

const STATE_TO_NOTION_STATUS: Record<string, string> = {
  TICKET_CREATED: 'To Do',
  PLANNING: 'In Progress',
  IMPLEMENTING: 'In Progress',
  PR_CREATED: 'In Review',
  DONE: 'Done',
  ABANDONED: 'Cancelled',
}

export function mapOutboxAction(action: string): SyncAction {
  const mapped = ACTION_MAP[action as OutboxAction]
  if (!mapped) {
    throw new Error(`Unknown outbox action: ${action}`)
  }
  return mapped
}

export function mapStateToNotionStatus(state: string): string {
  const mapped = STATE_TO_NOTION_STATUS[state]
  if (!mapped) {
    throw new Error(`Unknown pipeline state: ${state}`)
  }
  return mapped
}

export function transformPayload(
  action: string,
  payload: Record<string, unknown>
): { status?: string; prUrl?: string } {
  switch (action) {
    case 'UPDATE_NOTION_STATUS': {
      const state = payload.state as string | undefined
      if (!state) {
        throw new Error('Missing state in UPDATE_NOTION_STATUS payload')
      }
      return { status: mapStateToNotionStatus(state) }
    }
    case 'UPDATE_PR_URL': {
      const prUrl = payload.prUrl as string | undefined
      if (!prUrl) {
        throw new Error('Missing prUrl in UPDATE_PR_URL payload')
      }
      return { prUrl }
    }
    case 'MARK_DONE':
      return {}
    default:
      throw new Error(`Unknown action for payload transformation: ${action}`)
  }
}

export interface PublishResult {
  published: number
  skipped: number
}

export async function publishPendingOutbox(pool: Pool): Promise<PublishResult> {
  const client = await pool.connect()
  try {
    const result = await client.query<{
      id: string
      ticket_id: string
      action: string
      payload: Record<string, unknown>
      idempotency_key: string
      notion_page_id: string | null
    }>(`
      SELECT 
        o.id, 
        o.ticket_id, 
        o.action, 
        o.payload, 
        o.idempotency_key,
        t.notion_page_id
      FROM sync_outbox o
      JOIN tickets t ON t.id = o.ticket_id
      WHERE o.published = FALSE
      ORDER BY o.created_at
      LIMIT 100
    `)

    if (result.rows.length === 0) {
      return { published: 0, skipped: 0 }
    }

    const pubsubClient = getPubSub()
    const topic = pubsubClient.topic(NOTION_SYNC_TOPIC)

    let published = 0
    let skipped = 0

    for (const row of result.rows) {
      if (!row.notion_page_id) {
        logger.info(
          { ticketId: row.ticket_id, outboxId: row.id },
          'Skipping outbox item: ticket has no notion_page_id (GitHub-sourced)'
        )
        await client.query(
          `UPDATE sync_outbox SET published = TRUE, published_at = NOW() WHERE id = $1`,
          [row.id]
        )
        skipped++
        continue
      }

      try {
        const message = {
          ticketId: row.ticket_id,
          notionPageId: row.notion_page_id,
          action: mapOutboxAction(row.action),
          payload: transformPayload(row.action, row.payload),
          idempotencyKey: row.idempotency_key,
        }

        await topic.publishMessage({
          json: message,
        })

        await client.query(
          `UPDATE sync_outbox SET published = TRUE, published_at = NOW() WHERE id = $1`,
          [row.id]
        )

        published++
      } catch (err) {
        logger.error({ err, outboxId: row.id }, 'Failed to publish outbox item')
      }
    }

    return { published, skipped }
  } finally {
    client.release()
  }
}
