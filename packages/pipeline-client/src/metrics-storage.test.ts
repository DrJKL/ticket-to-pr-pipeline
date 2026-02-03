import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { MetricsStorage } from './metrics-storage.js'
import type { MetricsSummary, PersistedMetricsEntry } from './metrics-storage.js'
import type { Storage, Bucket } from '@google-cloud/storage'

const mockMetrics: MetricsSummary = {
  generatedAt: '2026-02-03T12:00:00Z',
  period: '30d',
  total: 45,
  completed: 39,
  failed: 4,
  inProgress: 2,
  successRate: 90.7,
  avgCycleTimeHours: 2.3,
  minCycleTimeHours: 0.5,
  maxCycleTimeHours: 8.2,
}

function createMockStorage() {
  const mockSave = vi.fn().mockResolvedValue(undefined)
  const mockDownload = vi.fn()
  const mockExists = vi.fn()
  const mockGetFiles = vi.fn().mockResolvedValue([[]])

  const mockFile = vi.fn().mockImplementation(() => ({
    save: mockSave,
    download: mockDownload,
    exists: mockExists,
  })) as unknown as ReturnType<Bucket['file']>

  const mockBucket = {
    file: mockFile,
    getFiles: mockGetFiles,
  } as unknown as Bucket

  const mockStorage = {
    bucket: vi.fn().mockReturnValue(mockBucket),
  } as unknown as Storage

  return {
    storage: mockStorage,
    bucket: mockBucket,
    file: mockFile,
    save: mockSave,
    download: mockDownload,
    exists: mockExists,
    getFiles: mockGetFiles,
  }
}

describe('MetricsStorage', () => {
  let mocks: ReturnType<typeof createMockStorage>
  let storage: MetricsStorage

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-02-03T12:00:00Z'))

    mocks = createMockStorage()
    storage = new MetricsStorage({
      bucketName: 'test-metrics-bucket',
      agentId: 'agent-001',
      vmId: 'vm-us-central1-a',
      storage: mocks.storage,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('writeDaily', () => {
    it('writes metrics to the correct daily path', async () => {
      await storage.writeDaily(mockMetrics)

      expect(mocks.file).toHaveBeenCalledWith('daily/2026/02/2026-02-03-agent-001.jsonl')
      expect(mocks.save).toHaveBeenCalledWith(
        expect.stringContaining('"agentId":"agent-001"'),
        expect.objectContaining({
          contentType: 'application/x-ndjson',
          resumable: false,
        })
      )
    })

    it('includes vmId in the entry when provided', async () => {
      await storage.writeDaily(mockMetrics)

      const savedContent = mocks.save.mock.calls[0][0] as string
      const parsed = JSON.parse(savedContent.trim()) as PersistedMetricsEntry

      expect(parsed.vmId).toBe('vm-us-central1-a')
      expect(parsed.agentId).toBe('agent-001')
      expect(parsed.date).toBe('2026-02-03')
      expect(parsed.metrics).toEqual(mockMetrics)
    })

    it('appends newline to content for JSONL format', async () => {
      await storage.writeDaily(mockMetrics)

      const savedContent = mocks.save.mock.calls[0][0] as string
      expect(savedContent.endsWith('\n')).toBe(true)
    })
  })

  describe('readRange', () => {
    it('returns empty array when no files exist', async () => {
      mocks.getFiles.mockResolvedValue([[]])

      const result = await storage.readRange(new Date('2026-02-01'), new Date('2026-02-03'))

      expect(result).toEqual([])
    })

    it('parses JSONL content from multiple files', async () => {
      const entry1: PersistedMetricsEntry = {
        date: '2026-02-01',
        agentId: 'agent-001',
        metrics: mockMetrics,
      }

      const entry2: PersistedMetricsEntry = {
        date: '2026-02-01',
        agentId: 'agent-002',
        metrics: { ...mockMetrics, total: 50 },
      }

      const mockFile1 = {
        download: vi.fn().mockResolvedValue([Buffer.from(JSON.stringify(entry1) + '\n')]),
      }
      const mockFile2 = {
        download: vi.fn().mockResolvedValue([Buffer.from(JSON.stringify(entry2) + '\n')]),
      }

      mocks.getFiles.mockResolvedValue([[mockFile1, mockFile2]])

      const result = await storage.readRange(new Date('2026-02-01'), new Date('2026-02-01'))

      expect(result).toHaveLength(2)
      expect(result[0].agentId).toBe('agent-001')
      expect(result[1].agentId).toBe('agent-002')
    })

    it('handles download errors gracefully', async () => {
      const mockFile = {
        download: vi.fn().mockRejectedValue(new Error('File not found')),
      }

      mocks.getFiles.mockResolvedValue([[mockFile]])

      const result = await storage.readRange(new Date('2026-02-01'), new Date('2026-02-01'))

      expect(result).toEqual([])
    })
  })

  describe('getLatestSummary', () => {
    it('returns null when summary does not exist', async () => {
      mocks.exists.mockResolvedValue([false])

      const result = await storage.getLatestSummary()

      expect(mocks.file).toHaveBeenCalledWith('latest/summary.json')
      expect(result).toBeNull()
    })

    it('returns parsed summary when it exists', async () => {
      const entry: PersistedMetricsEntry = {
        date: '2026-02-03',
        agentId: 'agent-001',
        metrics: mockMetrics,
      }

      mocks.exists.mockResolvedValue([true])
      mocks.download.mockResolvedValue([Buffer.from(JSON.stringify(entry))])

      const result = await storage.getLatestSummary()

      expect(result).toEqual(entry)
    })

    it('returns null on download error', async () => {
      mocks.exists.mockResolvedValue([true])
      mocks.download.mockRejectedValue(new Error('Download failed'))

      const result = await storage.getLatestSummary()

      expect(result).toBeNull()
    })
  })

  describe('writeLatestSummary', () => {
    it('writes summary to latest/summary.json', async () => {
      await storage.writeLatestSummary(mockMetrics)

      expect(mocks.file).toHaveBeenCalledWith('latest/summary.json')
      expect(mocks.save).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          contentType: 'application/json',
          resumable: false,
        })
      )
    })

    it('writes formatted JSON', async () => {
      await storage.writeLatestSummary(mockMetrics)

      const savedContent = mocks.save.mock.calls[0][0] as string
      expect(savedContent).toContain('\n')

      const parsed = JSON.parse(savedContent) as PersistedMetricsEntry
      expect(parsed.metrics).toEqual(mockMetrics)
    })
  })

  describe('constructor', () => {
    it('works without vmId', () => {
      const storageWithoutVm = new MetricsStorage({
        bucketName: 'test-bucket',
        agentId: 'agent-002',
        storage: mocks.storage,
      })

      expect(storageWithoutVm).toBeInstanceOf(MetricsStorage)
    })
  })
})
