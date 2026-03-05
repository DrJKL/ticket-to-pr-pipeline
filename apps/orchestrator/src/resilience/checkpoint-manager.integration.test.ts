import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { Pool } from 'pg'
import { randomUUID } from 'crypto'
import { CheckpointManager } from './checkpoint-manager.js'

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL

describe('CheckpointManager Integration', () => {
  let pool: Pool
  let manager: CheckpointManager
  const testRunIds: string[] = []
  const testTicketIds: string[] = []

  async function createTestPipelineRun(): Promise<string> {
    const ticketId = randomUUID()
    await pool.query(
      `INSERT INTO tickets (id, notion_page_id, title, state)
       VALUES ($1, $2, 'test-checkpoint', 'INTAKE')`,
      [ticketId, `test-notion-${ticketId.slice(0, 8)}`]
    )
    testTicketIds.push(ticketId)

    const runId = randomUUID()
    await pool.query(
      `INSERT INTO pipeline_runs (id, ticket_id, state, cycle_count, metadata)
       VALUES ($1, $2, 'QUEUED', 0, '{}')`,
      [runId, ticketId]
    )
    testRunIds.push(runId)
    return runId
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL })
    manager = new CheckpointManager({ pool })
  })

  beforeEach(async () => {
    // Clean up checkpoints from previous tests
    if (testRunIds.length > 0) {
      const placeholders = testRunIds.map((_, i) => `$${i + 1}`).join(', ')
      await pool.query(
        `DELETE FROM pipeline_checkpoints WHERE pipeline_run_id IN (${placeholders})`,
        testRunIds
      )
    }
  })

  afterAll(async () => {
    // Clean up test data
    if (testRunIds.length > 0) {
      const placeholders = testRunIds.map((_, i) => `$${i + 1}`).join(', ')
      await pool.query(
        `DELETE FROM pipeline_checkpoints WHERE pipeline_run_id IN (${placeholders})`,
        testRunIds
      )
      await pool.query(`DELETE FROM pipeline_runs WHERE id IN (${placeholders})`, testRunIds)
    }
    if (testTicketIds.length > 0) {
      const placeholders = testTicketIds.map((_, i) => `$${i + 1}`).join(', ')
      await pool.query(`DELETE FROM tickets WHERE id IN (${placeholders})`, testTicketIds)
    }
    await pool.end()
  })

  it('stores checkpoints in Postgres (pipeline_checkpoints table)', async () => {
    const runId = await createTestPipelineRun()

    const checkpoint = await manager.createCheckpoint(
      runId,
      'INTAKE',
      'COMPLETED',
      `${runId}:INTAKE`,
      { duration: 500 }
    )

    expect(checkpoint.id).toBeDefined()
    expect(checkpoint.pipelineRunId).toBe(runId)
    expect(checkpoint.step).toBe('INTAKE')
    expect(checkpoint.state).toBe('COMPLETED')
    expect(checkpoint.metadata).toEqual({ duration: 500 })

    const result = await pool.query('SELECT * FROM pipeline_checkpoints WHERE id = $1', [
      checkpoint.id,
    ])
    expect(result.rows).toHaveLength(1)
  })

  it('idempotency key prevents duplicate records (UNIQUE constraint)', async () => {
    const runId = await createTestPipelineRun()

    await manager.createCheckpoint(runId, 'INTAKE', 'COMPLETED', `${runId}:INTAKE`)

    // Same idempotency key should upsert, not throw
    const updated = await manager.createCheckpoint(runId, 'INTAKE', 'COMPLETED', `${runId}:INTAKE`)

    expect(updated.idempotencyKey).toBe(`${runId}:INTAKE`)

    const result = await pool.query(
      `SELECT COUNT(*)::int as count FROM pipeline_checkpoints WHERE idempotency_key = $1`,
      [`${runId}:INTAKE`]
    )
    expect(result.rows[0].count).toBe(1)
  })

  it("concurrent checkpoint writes don't conflict", async () => {
    const runId = await createTestPipelineRun()

    const writes = Array.from({ length: 5 }, (_, i) =>
      manager.createCheckpoint(runId, `STEP_${i}`, 'COMPLETED', `${runId}:STEP_${i}`)
    )

    const results = await Promise.all(writes)

    expect(results).toHaveLength(5)
    results.forEach((cp) => expect(cp.id).toBeDefined())
  })

  it('checkpoint query uses index on pipeline_run_id', async () => {
    const runId = await createTestPipelineRun()

    await manager.createCheckpoint(runId, 'INTAKE', 'COMPLETED', `${runId}:INTAKE`)

    const explainResult = await pool.query(
      `EXPLAIN SELECT * FROM pipeline_checkpoints WHERE pipeline_run_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [runId]
    )

    const plan = explainResult.rows.map((r: { 'QUERY PLAN': string }) => r['QUERY PLAN']).join('\n')
    expect(plan).toMatch(/Index|Bitmap/)
  })

  it('resume logic works with real DB data', async () => {
    const runId = await createTestPipelineRun()
    const steps = ['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION']

    await manager.createCheckpoint(runId, 'INTAKE', 'COMPLETED', `${runId}:INTAKE`)
    await manager.createCheckpoint(runId, 'RESEARCH', 'COMPLETED', `${runId}:RESEARCH`)

    const next = await manager.resumeFromCheckpoint(runId, steps)

    expect(next).toBe('PLANNING')
  })
})
