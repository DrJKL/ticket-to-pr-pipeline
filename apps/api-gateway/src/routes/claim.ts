import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { createLogger } from '@pipeline/logger'
import { ClaimTicketSchema, HeartbeatSchema, ReleaseSchema } from '../types/index.js'
import {
  claimTicket,
  heartbeatTicketLock,
  releaseTicketLock,
  getTicketLockInfo,
} from '../services/claim-service.js'
import { auditMiddleware } from '../middleware/audit.js'

const logger = createLogger({ service: 'api-gateway' })

const claim = new Hono()

claim.post(
  '/',
  zValidator('json', ClaimTicketSchema),
  auditMiddleware({
    action: 'ticket.claim',
    resourceType: 'ticket',
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const input = c.req.valid('json')
    const { agentId } = c.get('auth')

    if (!agentId) {
      throw new HTTPException(401, { message: 'Agent ID required' })
    }

    try {
      const result = await claimTicket({
        agentId,
        preferredStates: input.preferred_states,
        leaseDuration: input.lease_duration,
      })

      if (!result.ticket) {
        return c.body(null, 204)
      }

      return c.json({
        ticket: result.ticket,
        lease_expires_at: result.leaseExpiresAt?.toISOString() ?? null,
      })
    } catch (err) {
      logger.error({ err }, 'Failed to claim ticket')
      throw new HTTPException(500, { message: 'Failed to claim ticket' })
    }
  }
)

claim.post(
  '/:id/heartbeat',
  zValidator('json', HeartbeatSchema),
  auditMiddleware({
    action: 'ticket.heartbeat',
    resourceType: 'ticket',
    getResourceId: (c) => c.req.param('id'),
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const ticketId = c.req.param('id')
    const input = c.req.valid('json')
    const { agentId } = c.get('auth')

    if (!agentId) {
      throw new HTTPException(401, { message: 'Agent ID required' })
    }

    try {
      const result = await heartbeatTicketLock(ticketId, agentId, input.extension)

      if (!result.success) {
        throw new HTTPException(409, {
          message: result.errorMessage ?? 'Failed to extend lock',
        })
      }

      return c.json({
        renewed: true,
        expires_at: result.newExpiresAt?.toISOString() ?? null,
      })
    } catch (err) {
      if (err instanceof HTTPException) throw err
      logger.error({ err, ticketId }, 'Failed to heartbeat ticket lock')
      throw new HTTPException(500, { message: 'Failed to heartbeat ticket lock' })
    }
  }
)

claim.post(
  '/:id/release',
  zValidator('json', ReleaseSchema),
  auditMiddleware({
    action: 'ticket.release',
    resourceType: 'ticket',
    getResourceId: (c) => c.req.param('id'),
  }),
  async (c) => {
    const ticketId = c.req.param('id')
    const { agentId } = c.get('auth')

    if (!agentId) {
      throw new HTTPException(401, { message: 'Agent ID required' })
    }

    try {
      const result = await releaseTicketLock(ticketId, agentId)

      if (!result.success) {
        throw new HTTPException(409, {
          message: result.errorMessage ?? 'Failed to release lock',
        })
      }

      return c.json({ released: true })
    } catch (err) {
      if (err instanceof HTTPException) throw err
      logger.error({ err, ticketId }, 'Failed to release ticket lock')
      throw new HTTPException(500, { message: 'Failed to release ticket lock' })
    }
  }
)

claim.get('/:id/lock', async (c) => {
  const ticketId = c.req.param('id')

  try {
    const lockInfo = await getTicketLockInfo(ticketId)

    if (!lockInfo) {
      throw new HTTPException(404, { message: 'Ticket not found' })
    }

    return c.json({
      locked_by: lockInfo.lockedBy,
      locked_at: lockInfo.lockedAt?.toISOString() ?? null,
      lock_expires_at: lockInfo.lockExpiresAt?.toISOString() ?? null,
      is_locked: lockInfo.isLocked,
    })
  } catch (err) {
    if (err instanceof HTTPException) throw err
    logger.error({ err, ticketId }, 'Failed to get ticket lock info')
    throw new HTTPException(500, { message: 'Failed to get ticket lock info' })
  }
})

export { claim }
