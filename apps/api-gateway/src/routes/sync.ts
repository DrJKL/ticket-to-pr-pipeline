import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { createLogger } from '@pipeline/logger'
import { QueueSyncSchema } from '../types/index.js'
import { queueSync } from '../services/sync-service.js'
import { getTicketById } from '../services/ticket-service.js'
import { auditMiddleware } from '../middleware/audit.js'

const logger = createLogger({ service: 'api-gateway' })

const sync = new Hono()

sync.post(
  '/queue',
  zValidator('json', QueueSyncSchema),
  auditMiddleware({
    action: 'sync.queue',
    resourceType: 'sync',
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const { ticket_id, action, payload, priority } = c.req.valid('json')
    const { agentId } = c.get('auth')

    try {
      const ticket = await getTicketById(ticket_id)

      if (!ticket) {
        throw new HTTPException(404, { message: 'Ticket not found' })
      }

      if (!ticket.notion_page_id) {
        throw new HTTPException(400, { message: 'Ticket has no associated Notion page' })
      }

      const messageId = await queueSync(
        ticket_id,
        ticket.notion_page_id,
        action,
        payload,
        priority,
        agentId
      )

      return c.json({
        queued: true,
        message_id: messageId,
        ticket_id,
        action,
        priority,
      })
    } catch (err) {
      if (err instanceof HTTPException) throw err
      logger.error({ err, ticketId: ticket_id, action }, 'Failed to queue sync')
      throw new HTTPException(500, { message: 'Failed to queue sync request' })
    }
  }
)

export { sync }
