import { createLogger } from '@pipeline/logger'
import { getPool } from '@pipeline/db'
import type { Pool } from 'pg'
import type { Checkpoint } from '../types.js'

const logger = createLogger({ service: 'checkpoint-manager' })

export class CheckpointManager {
  private pool: Pool

  constructor({ pool }: { pool?: Pool } = {}) {
    this.pool = pool ?? getPool()
  }

  async createCheckpoint(
    runId: string,
    step: string,
    state: string,
    idempotencyKey: string,
    metadata: Record<string, unknown> = {},
  ): Promise<Checkpoint> {
    const result = await this.pool.query(
      `INSERT INTO pipeline_checkpoints (pipeline_run_id, step, state, idempotency_key, metadata)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (idempotency_key) DO UPDATE SET state = EXCLUDED.state
       RETURNING id, pipeline_run_id, step, state, idempotency_key, metadata, created_at`,
      [runId, step, state, idempotencyKey, JSON.stringify(metadata)],
    )

    const row = result.rows[0]
    const checkpoint: Checkpoint = {
      id: row.id,
      pipelineRunId: row.pipeline_run_id,
      step: row.step,
      state: row.state,
      idempotencyKey: row.idempotency_key,
      metadata: row.metadata,
      createdAt: row.created_at,
    }

    logger.info({ checkpoint }, 'Checkpoint created')
    return checkpoint
  }

  async getLastCheckpoint(runId: string): Promise<Checkpoint | null> {
    const result = await this.pool.query(
      `SELECT id, pipeline_run_id, step, state, idempotency_key, metadata, created_at
       FROM pipeline_checkpoints
       WHERE pipeline_run_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [runId],
    )

    if (result.rows.length === 0) {
      return null
    }

    const row = result.rows[0]
    return {
      id: row.id,
      pipelineRunId: row.pipeline_run_id,
      step: row.step,
      state: row.state,
      idempotencyKey: row.idempotency_key,
      metadata: row.metadata,
      createdAt: row.created_at,
    }
  }

  async isCompleted(idempotencyKey: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM pipeline_checkpoints WHERE idempotency_key = $1 AND state = 'COMPLETED' LIMIT 1`,
      [idempotencyKey],
    )

    return result.rows.length > 0
  }

  async resumeFromCheckpoint(runId: string, allSteps: string[]): Promise<string> {
    const result = await this.pool.query(
      `SELECT step, state FROM pipeline_checkpoints
       WHERE pipeline_run_id = $1
       ORDER BY created_at ASC`,
      [runId],
    )

    if (result.rows.length === 0) {
      return allSteps[0]
    }

    const completedSteps = new Set(
      result.rows
        .filter((row: { state: string }) => row.state === 'COMPLETED')
        .map((row: { step: string }) => row.step),
    )

    for (const step of allSteps) {
      if (!completedSteps.has(step)) {
        return step
      }
    }

    return allSteps[allSteps.length - 1]
  }

  async cleanup(completedRunIds: string[]): Promise<number> {
    if (completedRunIds.length === 0) {
      return 0
    }

    const placeholders = completedRunIds.map((_, i) => `$${i + 1}`).join(', ')
    const result = await this.pool.query(
      `DELETE FROM pipeline_checkpoints WHERE pipeline_run_id IN (${placeholders})`,
      completedRunIds,
    )

    const deleted = result.rowCount ?? 0
    logger.info({ completedRunIds, deleted }, 'Checkpoints cleaned up')
    return deleted
  }
}
