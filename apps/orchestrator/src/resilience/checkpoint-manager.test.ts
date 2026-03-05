import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CheckpointManager } from './checkpoint-manager.js'

const mockLogger = vi.hoisted(() => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => mockLogger,
}))

vi.mock('@pipeline/db', () => ({
  getPool: vi.fn(() => ({
    query: vi.fn(),
  })),
}))

const PIPELINE_STEPS = [
  'INTAKE',
  'RESEARCH',
  'PLANNING',
  'AWAITING_APPROVAL',
  'IMPLEMENTATION',
  'QA',
  'REVIEW',
  'PR_CREATION',
  'MAINTENANCE',
]

describe('CheckpointManager', () => {
  let manager: CheckpointManager
  let mockPool: { query: ReturnType<typeof vi.fn> }

  beforeEach(async () => {
    vi.clearAllMocks()
    const { getPool } = await import('@pipeline/db')
    mockPool = getPool() as unknown as { query: ReturnType<typeof vi.fn> }
    manager = new CheckpointManager({ pool: mockPool as never })
  })

  describe('createCheckpoint', () => {
    it('records action with idempotency key', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-1',
            pipeline_run_id: 'run-1',
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: 'run-1:INTAKE',
            metadata: {},
            created_at: new Date('2026-01-01'),
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        'run-1',
        'INTAKE',
        'COMPLETED',
        'run-1:INTAKE'
      )

      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining('idempotency_key'), [
        'run-1',
        'INTAKE',
        'COMPLETED',
        'run-1:INTAKE',
        '{}',
      ])
      expect(checkpoint.idempotencyKey).toBe('run-1:INTAKE')
    })

    it('stores pipeline run ID, step, state, metadata', async () => {
      const meta = { duration: 1234 }
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-2',
            pipeline_run_id: 'run-2',
            step: 'RESEARCH',
            state: 'COMPLETED',
            idempotency_key: 'run-2:RESEARCH',
            metadata: meta,
            created_at: new Date('2026-01-01'),
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        'run-2',
        'RESEARCH',
        'COMPLETED',
        'run-2:RESEARCH',
        meta
      )

      expect(checkpoint.pipelineRunId).toBe('run-2')
      expect(checkpoint.step).toBe('RESEARCH')
      expect(checkpoint.state).toBe('COMPLETED')
      expect(checkpoint.metadata).toEqual(meta)
    })

    it('timestamp is set automatically', async () => {
      const now = new Date('2026-03-05T12:00:00Z')
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-3',
            pipeline_run_id: 'run-3',
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: 'run-3:INTAKE',
            metadata: {},
            created_at: now,
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        'run-3',
        'INTAKE',
        'COMPLETED',
        'run-3:INTAKE'
      )

      expect(checkpoint.createdAt).toEqual(now)
      // SQL does not pass a timestamp — DB sets it via DEFAULT
      const sqlArg = mockPool.query.mock.calls[0][1] as string[]
      expect(sqlArg).not.toContainEqual(expect.any(Date))
    })
  })

  describe('getLastCheckpoint', () => {
    it('returns most recent checkpoint for pipeline run', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-latest',
            pipeline_run_id: 'run-1',
            step: 'PLANNING',
            state: 'COMPLETED',
            idempotency_key: 'run-1:PLANNING',
            metadata: {},
            created_at: new Date('2026-01-03'),
          },
        ],
      })

      const checkpoint = await manager.getLastCheckpoint('run-1')

      expect(checkpoint).not.toBeNull()
      expect(checkpoint!.step).toBe('PLANNING')
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('ORDER BY created_at DESC'),
        ['run-1']
      )
    })

    it('returns null for unknown pipeline run', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const checkpoint = await manager.getLastCheckpoint('run-unknown')

      expect(checkpoint).toBeNull()
    })
  })

  describe('isCompleted', () => {
    it('returns true if step already completed (idempotency)', async () => {
      mockPool.query.mockResolvedValue({ rows: [{ 1: 1 }] })

      const completed = await manager.isCompleted('run-1:INTAKE')

      expect(completed).toBe(true)
    })

    it('returns false if step not yet recorded', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const completed = await manager.isCompleted('run-1:INTAKE')

      expect(completed).toBe(false)
    })

    it('uses idempotency key for comparison', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      await manager.isCompleted('run-5:RESEARCH')

      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining('idempotency_key'), [
        'run-5:RESEARCH',
      ])
    })
  })

  describe('resumeFromCheckpoint', () => {
    it('returns next step to execute after last checkpoint', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          { step: 'INTAKE', state: 'COMPLETED' },
          { step: 'RESEARCH', state: 'COMPLETED' },
        ],
      })

      const next = await manager.resumeFromCheckpoint('run-1', PIPELINE_STEPS)

      expect(next).toBe('PLANNING')
    })

    it('skips already-completed steps', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          { step: 'INTAKE', state: 'COMPLETED' },
          { step: 'RESEARCH', state: 'COMPLETED' },
          { step: 'PLANNING', state: 'COMPLETED' },
          { step: 'AWAITING_APPROVAL', state: 'COMPLETED' },
        ],
      })

      const next = await manager.resumeFromCheckpoint('run-1', PIPELINE_STEPS)

      expect(next).toBe('IMPLEMENTATION')
    })

    it('returns first step if no checkpoints exist', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const next = await manager.resumeFromCheckpoint('run-1', PIPELINE_STEPS)

      expect(next).toBe('INTAKE')
    })

    it('handles pipeline with failed checkpoint — resumes from last success', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          { step: 'INTAKE', state: 'COMPLETED' },
          { step: 'RESEARCH', state: 'COMPLETED' },
          { step: 'PLANNING', state: 'FAILED' },
        ],
      })

      const next = await manager.resumeFromCheckpoint('run-1', PIPELINE_STEPS)

      expect(next).toBe('PLANNING')
    })
  })

  describe('cleanup', () => {
    it('removes checkpoints for completed pipelines', async () => {
      mockPool.query.mockResolvedValue({ rowCount: 5 })

      const deleted = await manager.cleanup(['run-1', 'run-2'])

      expect(deleted).toBe(5)
      expect(mockPool.query).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM pipeline_checkpoints'),
        ['run-1', 'run-2']
      )
    })

    it('retains checkpoints for active pipelines', async () => {
      mockPool.query.mockResolvedValue({ rowCount: 3 })

      await manager.cleanup(['run-done'])

      const sql = mockPool.query.mock.calls[0][0] as string
      const params = mockPool.query.mock.calls[0][1] as string[]
      expect(sql).toContain('WHERE pipeline_run_id IN')
      expect(params).toEqual(['run-done'])
      expect(params).not.toContain('run-active')
    })
  })
})
