import type { Pool, PoolClient } from 'pg';
import { createLogger } from '@pipeline/logger';
import { getPRStatus } from './github.js';

const logger = createLogger({ service: 'pr-checker' });

export interface PRCheckMessage {
  type: 'batch' | 'single';
  ticketId?: string;
}

interface TicketWithPR {
  id: string;
  github_repo: string;
  github_pr_number: number;
  github_pr_url: string;
}

export async function handlePRCheck(
  pool: Pool,
  message: PRCheckMessage
): Promise<{ checked: number; transitioned: number }> {
  const client = await pool.connect();
  try {
    let tickets: TicketWithPR[];

    if (message.type === 'single' && message.ticketId) {
      const result = await client.query<TicketWithPR>(
        `
        SELECT id, github_repo, github_pr_number, github_pr_url
        FROM tickets
        WHERE id = $1
          AND state = 'PR_CREATED'
          AND github_pr_number IS NOT NULL
          AND github_repo IS NOT NULL
      `,
        [message.ticketId]
      );
      tickets = result.rows;
    } else {
      const result = await client.query<TicketWithPR>(`
        SELECT id, github_repo, github_pr_number, github_pr_url
        FROM tickets
        WHERE state = 'PR_CREATED'
          AND github_pr_number IS NOT NULL
          AND github_repo IS NOT NULL
      `);
      tickets = result.rows;
    }

    let transitioned = 0;

    for (const ticket of tickets) {
      try {
        const status = await getPRStatus(ticket.github_repo, ticket.github_pr_number);

        if (status.merged) {
          await transitionTicket(client, ticket.id, 'DONE', {
            mergedAt: status.mergedAt,
          });
          transitioned++;
        } else if (status.closed) {
          await transitionTicket(client, ticket.id, 'ABANDONED', {
            closedWithoutMerge: true,
          });
          transitioned++;
        }
      } catch (err) {
        logger.error({ err, ticketId: ticket.id }, 'Failed to check PR for ticket');
      }
    }

    return { checked: tickets.length, transitioned };
  } finally {
    client.release();
  }
}

async function transitionTicket(
  client: PoolClient,
  ticketId: string,
  newState: string,
  metadata: Record<string, unknown>
): Promise<void> {
  await client.query('BEGIN');
  try {
    const result = await client.query<{ success: boolean; error_message: string | null }>(
      `SELECT * FROM transition_state($1, $2, $3, $4, $5)`,
      [ticketId, newState, 'pr_check', 'pr-checker-worker', JSON.stringify(metadata)]
    );

    if (!result.rows[0]?.success) {
      throw new Error(result.rows[0]?.error_message || 'Unknown transition error');
    }

    const idempotencyKey = `pr-check:${ticketId}:${newState}:${Date.now()}`;
    await client.query(
      `
      INSERT INTO sync_outbox (ticket_id, action, payload, idempotency_key)
      VALUES ($1, $2, $3, $4)
    `,
      [
        ticketId,
        'UPDATE_NOTION_STATUS',
        JSON.stringify({ state: newState, ...metadata }),
        idempotencyKey,
      ]
    );

    await client.query('COMMIT');
    logger.info({ ticketId, newState }, 'Transitioned ticket');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}
