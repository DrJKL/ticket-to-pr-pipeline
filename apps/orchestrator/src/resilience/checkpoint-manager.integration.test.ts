import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { Pool } from 'pg'
import { CheckpointManager } from './checkpoint-manager.js'

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL

describe('CheckpointManager Integration', () => {
  let pool: Pool
  let manager: CheckpointManager

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL })
    manager = new CheckpointManager({ pool })

    // Ensure table exists
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pipeline_checkpoints (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        pipeline_run_id TEXT NOT NULL,
        step TEXT NOT NULL,
        state TEXT NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        metadata JSONB NOT NULL DEFAULT '{}',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_pipeline_checkpoints_run_id
      ON pipeline_checkpoints (pipeline_run_id)
    `)
  })

  beforeEach(async () => {
    await pool.query(`DELETE FROM pipeline_checkpoints WHERE pipeline_run_id LIKE 'test-%'`)
  })

  afterAll(async () => {
    await pool.query(`DELETE FROM pipeline_checkpoints WHERE pipeline_run_id LIKE 'test-%'`)
    await pool.end()
  })

  it('stores checkpoints in Postgres (pipeline_checkpoints table)', async () => {
    const checkpoint = await manager.createCheckpoint(
      'test-run-1',
      'INTAKE',
      'COMPLETED',
      'test-run-1:INTAKE',
      { duration: 500 },
    )

    expect(checkpoint.id).toBeDefined()
    expect(checkpoint.pipelineRunId).toBe('test-run-1')
    expect(checkpoint.step).toBe('INTAKE')
    expect(checkpoint.state).toBe('COMPLETED')
    expect(checkpoint.metadata).toEqual({ duration: 500 })

    const result = await pool.query(
      'SELECT * FROM pipeline_checkpoints WHERE id = $1',
      [checkpoint.id],
    )
    expect(result.rows).toHaveLength(1)
  })

  it('idempotency key prevents duplicate records (UNIQUE constraint)', async () => {
    await manager.createCheckpoint('test-run-2', 'INTAKE', 'COMPLETED', 'test-run-2:INTAKE')

    // Same idempotency key should upsert, not throw
    const updated = await manager.createCheckpoint(
      'test-run-2',
      'INTAKE',
      'COMPLETED',
      'test-run-2:INTAKE',
    )

    expect(updated.idempotencyKey).toBe('test-run-2:INTAKE')

    const result = await pool.query(
      `SELECT COUNT(*)::int as count FROM pipeline_checkpoints WHERE idempotency_key = $1`,
      ['test-run-2:INTAKE'],
    )
    expect(result.rows[0].count).toBe(1)
  })

  it('concurrent checkpoint writes don\'t conflict', async () => {
    const writes = Array.from({ length: 5 }, (_, i) =>
      manager.createCheckpoint(
        'test-run-3',
        `STEP_${i}`,
        'COMPLETED',
        `test-run-3:STEP_${i}`,
      ),
    )

    const results = await Promise.all(writes)

    expect(results).toHaveLength(5)
    results.forEach((cp) => expect(cp.id).toBeDefined())
  })

  it('checkpoint query uses index on pipeline_run_id', async () => {
    await manager.createCheckpoint('test-run-4', 'INTAKE', 'COMPLETED', 'test-run-4:INTAKE')

    const explainResult = await pool.query(
      `EXPLAIN SELECT * FROM pipeline_checkpoints WHERE pipeline_run_id = $1 ORDER BY created_at DESC LIMIT 1`,
      ['test-run-4'],
    )

    const plan = explainResult.rows.map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN']).join('\n')
    expect(plan).toMatch(/Index|Bitmap/)
  })

  it('resume logic works with real DB data', async () => {
    const steps = ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION']

    await manager.createCheckpoint('test-run-5', 'INTAKE', 'COMPLETED', 'test-run-5:INTAKE')
    await manager.createCheckpoint('test-run-5', 'RESEARCH', 'COMPLETED', 'test-run-5:RESEARCH')

    const next = await manager.resumeFromCheckpoint('test-run-5', steps)

    expect(next).toBe('PLANNING')
  })
})
