import crypto from 'crypto'
import { PubSub } from '@google-cloud/pubsub'
import type { Pool } from 'pg'
import { createLogger } from '@pipeline/logger'

const logger = createLogger({ service: 'pr-checker' })

export function verifyGitHubSignature(
  payload: string,
  signature: string | undefined,
  secret: string
): boolean {
  if (!signature) {
    logger.warn('Missing X-Hub-Signature-256 header')
    return false
  }

  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(payload).digest('hex')

  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  } catch {
    return false
  }
}

const PR_CHECK_TOPIC = process.env.PR_CHECK_TOPIC || 'pr-check-requests'

let pubsub: PubSub | null = null

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub()
  }
  return pubsub
}

export interface PullRequestWebhookPayload {
  action: string
  pull_request: {
    merged: boolean
    html_url: string
    number: number
  }
  repository: {
    full_name: string
  }
}

export async function handleGitHubWebhook(
  pool: Pool,
  payload: PullRequestWebhookPayload
): Promise<{ processed: boolean; ticketId?: string }> {
  if (payload.action !== 'closed') {
    return { processed: false }
  }

  if (!payload.pull_request.merged) {
    return { processed: false }
  }

  const prUrl = payload.pull_request.html_url

  const result = await pool.query<{ id: string }>(
    `
    SELECT id
    FROM tickets
    WHERE github_pr_url = $1
      AND state = 'PR_CREATED'
  `,
    [prUrl]
  )

  if (result.rows.length === 0) {
    logger.info({ prUrl }, 'No matching ticket found for PR')
    return { processed: false }
  }

  const ticketId = result.rows[0].id

  const pubsub = getPubSub()
  const topic = pubsub.topic(PR_CHECK_TOPIC)

  await topic.publishMessage({
    json: {
      type: 'single',
      ticketId,
    },
  })

  logger.info({ ticketId }, 'Published immediate check for ticket')
  return { processed: true, ticketId }
}
