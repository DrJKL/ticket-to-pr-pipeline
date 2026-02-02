import type { Pool } from 'pg';

export interface SyncLogParams {
  ticketId: string | null;
  queueItemId?: string | null;
  action: string;
  source: string;
  requestPayload?: Record<string, unknown>;
  responsePayload?: Record<string, unknown>;
  result: 'SUCCESS' | 'FAILURE' | 'PARTIAL';
  errorDetails?: string | null;
  durationMs: number;
}

export async function logSync(pool: Pool, params: SyncLogParams): Promise<string> {
  const {
    ticketId,
    queueItemId,
    action,
    source,
    requestPayload,
    responsePayload,
    result,
    errorDetails,
    durationMs,
  } = params;

  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO sync_log (
      ticket_id,
      queue_item_id,
      action,
      source,
      request_payload,
      response_payload,
      result,
      error_details,
      duration_ms
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    RETURNING id`,
    [
      ticketId,
      queueItemId ?? null,
      action,
      source,
      requestPayload ? JSON.stringify(requestPayload) : null,
      responsePayload ? JSON.stringify(responsePayload) : null,
      result,
      errorDetails ?? null,
      durationMs,
    ]
  );

  return rows[0].id;
}
