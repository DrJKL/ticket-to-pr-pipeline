import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { HTTPException } from 'hono/http-exception';
import {
  CreateTicketSchema,
  TransitionStateSchema,
  SetPRCreatedSchema,
  ListTicketsQuerySchema,
} from '../types/index.js';
import {
  createTicket,
  getTicketById,
  findByNotionId,
  listTickets,
  transitionState,
  setPRCreated,
} from '../services/ticket-service.js';

const tickets = new Hono();

tickets.post('/', zValidator('json', CreateTicketSchema), async (c) => {
  const input = c.req.valid('json');
  const { agentId } = c.get('auth');

  try {
    const ticket = await createTicket(input, agentId);
    return c.json(ticket, 201);
  } catch (err) {
    console.error('Failed to create ticket:', err);
    throw new HTTPException(500, { message: 'Failed to create ticket' });
  }
});

tickets.get('/', zValidator('query', ListTicketsQuerySchema), async (c) => {
  const query = c.req.valid('query');

  try {
    const result = await listTickets(query);
    return c.json({
      tickets: result.tickets,
      total: result.total,
      limit: query.limit,
      offset: query.offset,
    });
  } catch (err) {
    console.error('Failed to list tickets:', err);
    throw new HTTPException(500, { message: 'Failed to list tickets' });
  }
});

tickets.get('/:id', async (c) => {
  const id = c.req.param('id');

  try {
    const ticket = await getTicketById(id);

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' });
    }

    return c.json(ticket);
  } catch (err) {
    if (err instanceof HTTPException) throw err;
    console.error('Failed to get ticket:', err);
    throw new HTTPException(500, { message: 'Failed to get ticket' });
  }
});

tickets.get('/by-notion/:notionPageId', async (c) => {
  const notionPageId = c.req.param('notionPageId');

  try {
    const ticket = await findByNotionId(notionPageId);

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' });
    }

    return c.json(ticket);
  } catch (err) {
    if (err instanceof HTTPException) throw err;
    console.error('Failed to find ticket by Notion ID:', err);
    throw new HTTPException(500, { message: 'Failed to find ticket' });
  }
});

tickets.post('/:id/transition', zValidator('json', TransitionStateSchema), async (c) => {
  const id = c.req.param('id');
  const input = c.req.valid('json');
  const { agentId } = c.get('auth');

  try {
    const ticket = await transitionState(id, input.to_state, agentId, input.trigger);
    return c.json(ticket);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to transition state';

    if (message.includes('Invalid state transition') || message.includes('not found')) {
      throw new HTTPException(400, { message });
    }

    console.error('Failed to transition ticket state:', err);
    throw new HTTPException(500, { message: 'Failed to transition state' });
  }
});

tickets.post('/:id/pr', zValidator('json', SetPRCreatedSchema), async (c) => {
  const id = c.req.param('id');
  const { pr_url } = c.req.valid('json');
  const { agentId } = c.get('auth');

  try {
    const ticket = await setPRCreated(id, pr_url, agentId);
    return c.json(ticket);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to set PR';

    if (message.includes('Invalid') || message.includes('not found')) {
      throw new HTTPException(400, { message });
    }

    console.error('Failed to set PR:', err);
    throw new HTTPException(500, { message: 'Failed to set PR' });
  }
});

export { tickets };
