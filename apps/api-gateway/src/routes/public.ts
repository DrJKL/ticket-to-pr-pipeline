import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { createLogger } from '@pipeline/logger'
import { ListTicketsQuerySchema } from '../types/index.js'
import { getTicketById, listTickets } from '../services/ticket-service.js'

const logger = createLogger({ service: 'api-gateway' })

const publicRoutes = new Hono()

publicRoutes.get('/tickets', zValidator('query', ListTicketsQuerySchema), async (c) => {
  const query = c.req.valid('query')

  try {
    const result = await listTickets(query)
    return c.json({
      tickets: result.tickets,
      total: result.total,
      limit: query.limit,
      offset: query.offset,
    })
  } catch (err) {
    logger.error({ err }, 'Failed to list tickets')
    throw new HTTPException(500, { message: 'Failed to list tickets' })
  }
})

publicRoutes.get('/tickets/:id', async (c) => {
  const id = c.req.param('id')

  try {
    const ticket = await getTicketById(id)

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' })
    }

    return c.json(ticket)
  } catch (err) {
    if (err instanceof HTTPException) throw err
    logger.error({ err, ticketId: id }, 'Failed to get ticket')
    throw new HTTPException(500, { message: 'Failed to get ticket' })
  }
})

publicRoutes.get('/orchestrator/status', async (c) => {
  const url = process.env.ORCHESTRATOR_INTERNAL_URL || 'http://orchestrator:8080'
  try {
    const upstream = await fetch(`${url}/health`)
    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: { 'content-type': 'application/json' },
    })
  } catch {
    return c.json({ status: 'unavailable' }, 502)
  }
})

export { publicRoutes }
