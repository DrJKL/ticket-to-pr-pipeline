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

  describe('edge cases and failure recovery', () => {
    it('createCheckpoint with empty runId passes it to the query', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-empty',
            pipeline_run_id: '',
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: ':INTAKE',
            metadata: {},
            created_at: new Date(),
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint('', 'INTAKE', 'COMPLETED', ':INTAKE')

      expect(checkpoint.pipelineRunId).toBe('')
      expect(mockPool.query).toHaveBeenCalledWith(expect.any(String), [
        '',
        'INTAKE',
        'COMPLETED',
        ':INTAKE',
        '{}',
      ])
    })

    it('createCheckpoint with very long runId preserves full value', async () => {
      const longId = 'run-' + 'x'.repeat(500)
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-long',
            pipeline_run_id: longId,
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: `${longId}:INTAKE`,
            metadata: {},
            created_at: new Date(),
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        longId,
        'INTAKE',
        'COMPLETED',
        `${longId}:INTAKE`
      )

      expect(checkpoint.pipelineRunId).toBe(longId)
      expect(checkpoint.pipelineRunId.length).toBe(504)
    })

    it('createCheckpoint with all valid pipeline phases', async () => {
      for (const step of PIPELINE_STEPS) {
        mockPool.query.mockResolvedValueOnce({
          rows: [
            {
              id: `cp-${step}`,
              pipeline_run_id: 'run-all',
              step,
              state: 'COMPLETED',
              idempotency_key: `run-all:${step}`,
              metadata: {},
              created_at: new Date(),
            },
          ],
        })

        const checkpoint = await manager.createCheckpoint(
          'run-all',
          step,
          'COMPLETED',
          `run-all:${step}`
        )

        expect(checkpoint.step).toBe(step)
      }

      expect(mockPool.query).toHaveBeenCalledTimes(PIPELINE_STEPS.length)
    })

    it('getLastCheckpoint returns null when no checkpoints exist for run', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const result = await manager.getLastCheckpoint('run-nonexistent')

      expect(result).toBeNull()
    })

    it('getLastCheckpoint returns most recent via ORDER BY DESC query', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-latest',
            pipeline_run_id: 'run-1',
            step: 'QA',
            state: 'COMPLETED',
            idempotency_key: 'run-1:QA',
            metadata: {},
            created_at: new Date('2026-03-05'),
          },
        ],
      })

      const result = await manager.getLastCheckpoint('run-1')

      expect(result).not.toBeNull()
      expect(result!.step).toBe('QA')
      const sql = mockPool.query.mock.calls[0][0] as string
      expect(sql).toContain('ORDER BY created_at DESC')
      expect(sql).toContain('LIMIT 1')
    })

    it('isCompleted for key that was never created returns false', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const completed = await manager.isCompleted('never-created-key')

      expect(completed).toBe(false)
    })

    it('isCompleted for completed key returns true', async () => {
      mockPool.query.mockResolvedValue({ rows: [{ 1: 1 }] })

      const completed = await manager.isCompleted('run-1:INTAKE')

      expect(completed).toBe(true)
      expect(mockPool.query).toHaveBeenCalledWith(expect.stringContaining("state = 'COMPLETED'"), [
        'run-1:INTAKE',
      ])
    })

    it('isCompleted for in-progress key returns false (only COMPLETED matches)', async () => {
      mockPool.query.mockResolvedValue({ rows: [] })

      const completed = await manager.isCompleted('run-1:IN_PROGRESS_KEY')

      expect(completed).toBe(false)
    })

    it('multiple checkpoints for same runId with different phases resume correctly', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          { step: 'INTAKE', state: 'COMPLETED' },
          { step: 'RESEARCH', state: 'COMPLETED' },
          { step: 'PLANNING', state: 'FAILED' },
          { step: 'IMPLEMENTATION', state: 'COMPLETED' },
        ],
      })

      const next = await manager.resumeFromCheckpoint('run-multi', PIPELINE_STEPS)

      // PLANNING failed so it should be the resume point, even though IMPLEMENTATION completed
      expect(next).toBe('PLANNING')
    })

    it('checkpoint data integrity — all fields are preserved from DB row', async () => {
      const now = new Date('2026-03-05T10:30:00Z')
      const meta = { nested: { deep: true }, arr: [1, 2, 3], str: 'value' }
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-integrity',
            pipeline_run_id: 'run-int',
            step: 'RESEARCH',
            state: 'COMPLETED',
            idempotency_key: 'run-int:RESEARCH',
            metadata: meta,
            created_at: now,
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        'run-int',
        'RESEARCH',
        'COMPLETED',
        'run-int:RESEARCH',
        meta
      )

      expect(checkpoint).toEqual({
        id: 'cp-integrity',
        pipelineRunId: 'run-int',
        step: 'RESEARCH',
        state: 'COMPLETED',
        idempotencyKey: 'run-int:RESEARCH',
        metadata: meta,
        createdAt: now,
      })
    })

    it('createCheckpoint with special characters in metadata', async () => {
      const specialMeta = {
        message: 'it\'s a "test" with <html> & symbols',
        unicode: '日本語テスト 🚀',
        path: 'C:\\Users\\test\\file.ts',
      }
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-special',
            pipeline_run_id: 'run-special',
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: 'run-special:INTAKE',
            metadata: specialMeta,
            created_at: new Date(),
          },
        ],
      })

      const checkpoint = await manager.createCheckpoint(
        'run-special',
        'INTAKE',
        'COMPLETED',
        'run-special:INTAKE',
        specialMeta
      )

      expect(checkpoint.metadata).toEqual(specialMeta)
      // Metadata is JSON.stringify'd before passing to query
      const queryArgs = mockPool.query.mock.calls[0][1] as string[]
      expect(queryArgs[4]).toBe(JSON.stringify(specialMeta))
    })

    it('createCheckpoint is idempotent for same key via ON CONFLICT', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          {
            id: 'cp-idem',
            pipeline_run_id: 'run-1',
            step: 'INTAKE',
            state: 'COMPLETED',
            idempotency_key: 'run-1:INTAKE',
            metadata: {},
            created_at: new Date(),
          },
        ],
      })

      await manager.createCheckpoint('run-1', 'INTAKE', 'COMPLETED', 'run-1:INTAKE')
      await manager.createCheckpoint('run-1', 'INTAKE', 'COMPLETED', 'run-1:INTAKE')

      // Both calls use ON CONFLICT DO UPDATE — DB handles idempotency
      const sql = mockPool.query.mock.calls[0][0] as string
      expect(sql).toContain('ON CONFLICT (idempotency_key) DO UPDATE')
      expect(mockPool.query).toHaveBeenCalledTimes(2)
    })

    it('resumeFromCheckpoint returns last step if all steps completed', async () => {
      mockPool.query.mockResolvedValue({
        rows: PIPELINE_STEPS.map((step) => ({ step, state: 'COMPLETED' })),
      })

      const next = await manager.resumeFromCheckpoint('run-done', PIPELINE_STEPS)

      expect(next).toBe('MAINTENANCE')
    })

    it('resumeFromCheckpoint skips non-COMPLETED states (IN_PROGRESS, FAILED)', async () => {
      mockPool.query.mockResolvedValue({
        rows: [
          { step: 'INTAKE', state: 'COMPLETED' },
          { step: 'RESEARCH', state: 'IN_PROGRESS' },
        ],
      })

      const next = await manager.resumeFromCheckpoint('run-partial', PIPELINE_STEPS)

      expect(next).toBe('RESEARCH')
    })

    it('cleanup with empty array returns 0 without querying', async () => {
      const deleted = await manager.cleanup([])

      expect(deleted).toBe(0)
      expect(mockPool.query).not.toHaveBeenCalled()
    })

    it('cleanup generates correct parameterized placeholders for multiple IDs', async () => {
      mockPool.query.mockResolvedValue({ rowCount: 10 })

      await manager.cleanup(['run-1', 'run-2', 'run-3'])

      const sql = mockPool.query.mock.calls[0][0] as string
      expect(sql).toContain('$1, $2, $3')
      expect(mockPool.query).toHaveBeenCalledWith(expect.any(String), ['run-1', 'run-2', 'run-3'])
    })

    it('cleanup returns 0 when rowCount is null', async () => {
      mockPool.query.mockResolvedValue({ rowCount: null })

      const deleted = await manager.cleanup(['run-null'])

      expect(deleted).toBe(0)
    })
  })
})
