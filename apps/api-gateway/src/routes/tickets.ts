import { Hono } from 'hono'
import { zValidator } from '@hono/zod-validator'
import { HTTPException } from 'hono/http-exception'
import { createLogger } from '@pipeline/logger'
import {
  CreateTicketSchema,
  TransitionStateSchema,
  SetPRCreatedSchema,
  ListTicketsQuerySchema,
  RegisterBranchSchema,
} from '../types/index.js'
import {
  createTicket,
  getTicketById,
  findByNotionId,
  findByGitHubIssue,
  listTickets,
  transitionState,
  setPRCreated,
  registerBranch,
} from '../services/ticket-service.js'
import { auditMiddleware } from '../middleware/audit.js'

const logger = createLogger({ service: 'api-gateway' })

const tickets = new Hono()

tickets.post(
  '/',
  zValidator('json', CreateTicketSchema),
  auditMiddleware({
    action: 'ticket.create',
    resourceType: 'ticket',
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const input = c.req.valid('json')
    const { agentId } = c.get('auth')

    try {
      const ticket = await createTicket(input, agentId, input.context)
      return c.json(ticket, 201)
    } catch (err) {
      logger.error({ err }, 'Failed to create ticket')
      throw new HTTPException(500, { message: 'Failed to create ticket' })
    }
  }
)

tickets.get('/', zValidator('query', ListTicketsQuerySchema), async (c) => {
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

tickets.get('/:id', async (c) => {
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

tickets.get('/by-notion/:notionPageId', async (c) => {
  const notionPageId = c.req.param('notionPageId')

  try {
    const ticket = await findByNotionId(notionPageId)

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' })
    }

    return c.json(ticket)
  } catch (err) {
    if (err instanceof HTTPException) throw err
    logger.error({ err, notionPageId }, 'Failed to find ticket by Notion ID')
    throw new HTTPException(500, { message: 'Failed to find ticket' })
  }
})

tickets.get('/by-github/:repo{.+}/:issueId', async (c) => {
  const repo = c.req.param('repo')
  const issueId = parseInt(c.req.param('issueId'), 10)

  if (isNaN(issueId)) {
    throw new HTTPException(400, { message: 'Invalid issue ID' })
  }

  try {
    const ticket = await findByGitHubIssue(repo, issueId)

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' })
    }

    return c.json(ticket)
  } catch (err) {
    if (err instanceof HTTPException) throw err
    logger.error({ err, repo, issueId }, 'Failed to find ticket by GitHub issue')
    throw new HTTPException(500, { message: 'Failed to find ticket' })
  }
})

tickets.post(
  '/:id/transition',
  zValidator('json', TransitionStateSchema),
  auditMiddleware({
    action: 'ticket.transition',
    resourceType: 'ticket',
    getResourceId: (c) => c.req.param('id'),
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const id = c.req.param('id')
    const input = c.req.valid('json')
    const { agentId } = c.get('auth')

    try {
      const ticket = await transitionState(id, input.to_state, agentId, input.reason, input.context)
      return c.json(ticket)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to transition state'

      if (message.includes('Invalid') || message.includes('not found')) {
        throw new HTTPException(400, { message })
      }

      logger.error({ err, ticketId: id }, 'Failed to transition ticket state')
      throw new HTTPException(500, { message: 'Failed to transition state' })
    }
  }
)

tickets.post(
  '/:id/pr',
  zValidator('json', SetPRCreatedSchema),
  auditMiddleware({
    action: 'ticket.set_pr',
    resourceType: 'ticket',
    getResourceId: (c) => c.req.param('id'),
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const id = c.req.param('id')
    const { pr_url } = c.req.valid('json')
    const { agentId } = c.get('auth')

    try {
      const ticket = await setPRCreated(id, pr_url, agentId)
      return c.json(ticket)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to set PR'

      if (message.includes('Invalid') || message.includes('not found')) {
        throw new HTTPException(400, { message })
      }

      logger.error({ err, ticketId: id }, 'Failed to set PR')
      throw new HTTPException(500, { message: 'Failed to set PR' })
    }
  }
)

tickets.post(
  '/:id/branch',
  zValidator('json', RegisterBranchSchema),
  auditMiddleware({
    action: 'ticket.register_branch',
    resourceType: 'ticket',
    getResourceId: (c) => c.req.param('id'),
    getRequestBody: (c) => c.req.valid('json' as never) as Record<string, unknown>,
  }),
  async (c) => {
    const id = c.req.param('id')
    const { branch, repo } = c.req.valid('json')
    const { agentId } = c.get('auth')

    try {
      const ticket = await registerBranch(id, branch, repo, agentId)
      return c.json(ticket)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to register branch'
      if (message.includes('not found')) {
        throw new HTTPException(404, { message })
      }
      logger.error({ err, ticketId: id }, 'Failed to register branch')
      throw new HTTPException(500, { message: 'Failed to register branch' })
    }
  }
)

export { tickets }
