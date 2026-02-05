import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { createLogger } from '@pipeline/logger'
import { getPool, closePool } from '@pipeline/db'
import { handlePRCheck, type PRCheckMessage } from './handler.js'
import { reconcileStaleTickets } from './reconciler.js'
import {
  handleGitHubWebhook,
  verifyGitHubSignature,
  type PullRequestWebhookPayload,
} from './webhook.js'
import { publishPendingOutbox } from './outbox-publisher.js'

const logger = createLogger({ service: 'pr-checker' })
const app = new Hono()

app.get('/health', async (c) => {
  try {
    const pool = getPool()
    await pool.query('SELECT 1')
    return c.json({ status: 'healthy', database: 'connected' })
  } catch (err) {
    logger.error({ err }, 'Health check failed')
    return c.json({ status: 'unhealthy', database: 'disconnected' }, 503)
  }
})

app.post('/', async (c) => {
  try {
    const body = await c.req.json<{
      message?: {
        data?: string
      }
    }>()

    if (!body.message?.data) {
      return c.json({ error: 'Missing message data' }, 400)
    }

    const decoded = Buffer.from(body.message.data, 'base64').toString('utf-8')
    const message: PRCheckMessage = JSON.parse(decoded)

    const pool = getPool()
    const result = await handlePRCheck(pool, message)

    const publishResult = await publishPendingOutbox(pool)
    logger.info(publishResult, 'Published outbox items')

    return c.json({
      success: true,
      checked: result.checked,
      transitioned: result.transitioned,
      published: publishResult.published,
      skipped: publishResult.skipped,
    })
  } catch (err) {
    logger.error({ err }, 'Error processing PR check message')
    return c.json({ error: 'Internal server error' }, 500)
  }
})

app.post('/publish-outbox', async (c) => {
  try {
    const pool = getPool()
    const result = await publishPendingOutbox(pool)

    logger.info(result, 'Outbox publish triggered')

    return c.json({
      published: result.published,
      skipped: result.skipped,
    })
  } catch (err) {
    logger.error({ err }, 'Error publishing outbox')
    return c.json({ error: 'Internal server error' }, 500)
  }
})

app.post('/webhook/github', async (c) => {
  try {
    const event = c.req.header('X-GitHub-Event')
    if (event !== 'pull_request') {
      return c.json({ message: 'Ignored non-pull_request event' })
    }

    const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET
    if (webhookSecret) {
      const rawBody = await c.req.text()
      const signature = c.req.header('X-Hub-Signature-256')

      if (!verifyGitHubSignature(rawBody, signature, webhookSecret)) {
        logger.warn('Invalid GitHub webhook signature')
        return c.json({ error: 'Invalid signature' }, 401)
      }

      const payload: PullRequestWebhookPayload = JSON.parse(rawBody)
      const pool = getPool()
      const result = await handleGitHubWebhook(pool, payload)

      return c.json({
        success: true,
        processed: result.processed,
        ticketId: result.ticketId,
      })
    }

    const payload: PullRequestWebhookPayload = await c.req.json()
    const pool = getPool()

    const result = await handleGitHubWebhook(pool, payload)

    return c.json({
      success: true,
      processed: result.processed,
      ticketId: result.ticketId,
    })
  } catch (err) {
    logger.error({ err }, 'Error processing GitHub webhook')
    return c.json({ error: 'Internal server error' }, 500)
  }
})

app.post('/reconcile', async (c) => {
  try {
    const pool = getPool()
    const rawHours = parseInt(c.req.query('staleness_hours') || '2', 10)
    const stalenessHours = Number.isFinite(rawHours) && rawHours >= 1 ? rawHours : 2
    const result = await reconcileStaleTickets(pool, stalenessHours)

    const publishResult = await publishPendingOutbox(pool)
    logger.info(result, 'Reconciliation complete')

    return c.json({
      success: true,
      ...result,
      published: publishResult.published,
    })
  } catch (err) {
    logger.error({ err }, 'Error during reconciliation')
    return c.json({ error: 'Internal server error' }, 500)
  }
})

const port = parseInt(process.env.PORT || '8080', 10)

const server = serve({
  fetch: app.fetch,
  port,
})

logger.info({ port }, 'PR Checker worker started')

async function shutdown() {
  logger.info('Shutting down gracefully')
  server.close()
  await closePool()
  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
