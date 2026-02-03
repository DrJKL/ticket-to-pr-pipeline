import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { HTTPException } from 'hono/http-exception';
import { createLogger } from '@pipeline/logger';
import { QueueSyncSchema } from '../types/index.js';
import { queueSync } from '../services/sync-service.js';
import { getTicketById } from '../services/ticket-service.js';

const logger = createLogger({ service: 'api-gateway' });

const sync = new Hono();

sync.post('/queue', zValidator('json', QueueSyncSchema), async (c) => {
  const { ticket_id, priority } = c.req.valid('json');
  const { agentId } = c.get('auth');

  try {
    const ticket = await getTicketById(ticket_id);

    if (!ticket) {
      throw new HTTPException(404, { message: 'Ticket not found' });
    }

    const messageId = await queueSync(ticket_id, priority, agentId);

    return c.json({
      queued: true,
      message_id: messageId,
      ticket_id,
      priority,
    });
  } catch (err) {
    if (err instanceof HTTPException) throw err;
    logger.error({ err, ticketId: ticket_id }, 'Failed to queue sync');
    throw new HTTPException(500, { message: 'Failed to queue sync request' });
  }
});

export { sync };
