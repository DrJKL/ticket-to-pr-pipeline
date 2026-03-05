import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockNotionTask, createMockRedis } from '@pipeline/shared'
import { NotionPoller, PRIORITY_WEIGHTS, RateLimitError } from './notion-poller.js'
import type { NotionClient, NotionPage, NotionPollerConfig } from './notion-poller.js'

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}))

const DEFAULT_CONFIG: NotionPollerConfig = {
  notionDatabaseId: 'db-123',
  userId: 'user-456',
  pollIntervalMs: 30_000,
}

function createMockNotionClient(
  results: NotionPage[] = []
): NotionClient & { databases: { query: ReturnType<typeof vi.fn> } } {
  return {
    databases: {
      query: vi.fn().mockResolvedValue({ results }),
    },
  }
}

describe('NotionPoller', () => {
  let mockNotion: ReturnType<typeof createMockNotionClient>
  let poller: NotionPoller

  beforeEach(() => {
    mockNotion = createMockNotionClient()
    poller = new NotionPoller({
      notionClient: mockNotion,
      config: DEFAULT_CONFIG,
    })
  })

  describe('pollTasks', () => {
    it('queries configured database for tasks assigned to user', async () => {
      await poller.pollTasks()

      expect(mockNotion.databases.query).toHaveBeenCalledWith(
        expect.objectContaining({
          database_id: 'db-123',
          filter: expect.objectContaining({
            and: expect.arrayContaining([
              expect.objectContaining({
                property: 'Assignee',
                people: { contains: 'user-456' },
              }),
            ]),
          }),
        })
      )
    })

    it('filters by status (Not Started, In Progress — not Done)', async () => {
      await poller.pollTasks()

      const callArgs = mockNotion.databases.query.mock.calls[0][0]
      const filter = callArgs.filter
      const statusFilter = filter.and.find((f: Record<string, unknown>) => 'or' in f)
      expect(statusFilter).toBeDefined()
      const statusNames = statusFilter.or.map(
        (f: Record<string, unknown>) => (f as Record<string, unknown>).property
      )
      expect(statusNames).toEqual(['Status', 'Status'])

      const statusValues = statusFilter.or.map(
        (f: Record<string, unknown>) => (f as Record<string, Record<string, unknown>>).status.equals
      )
      expect(statusValues).toContain('Not Started')
      expect(statusValues).toContain('In Progress')
      expect(statusValues).not.toContain('Done')
    })

    it('sorts by priority >> recency (most recent first within priority)', async () => {
      const urgent = createMockNotionTask({
        id: 'urgent-1',
        properties: {
          Name: { title: [{ plain_text: 'Urgent task' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'Urgent' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
        last_edited_time: '2025-01-01T00:00:00Z',
      }) as unknown as NotionPage

      const highRecent = createMockNotionTask({
        id: 'high-recent',
        properties: {
          Name: { title: [{ plain_text: 'High recent' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'High' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
        last_edited_time: '2025-06-01T00:00:00Z',
      }) as unknown as NotionPage

      const highOld = createMockNotionTask({
        id: 'high-old',
        properties: {
          Name: { title: [{ plain_text: 'High old' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'High' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
        last_edited_time: '2025-01-01T00:00:00Z',
      }) as unknown as NotionPage

      mockNotion.databases.query.mockResolvedValue({
        results: [highOld, urgent, highRecent],
      })

      const events = await poller.pollTasks()

      expect(events[0].payload.title).toBe('Urgent task')
      expect(events[1].payload.title).toBe('High recent')
      expect(events[2].payload.title).toBe('High old')
    })

    it('deduplicates against known task set (Redis)', async () => {
      const task = createMockNotionTask({ id: 'dedup-1' }) as unknown as NotionPage
      const redis = createMockRedis()
      const redisPoller = new NotionPoller({
        notionClient: mockNotion,
        redis,
        config: DEFAULT_CONFIG,
      })

      mockNotion.databases.query.mockResolvedValue({ results: [task] })

      const first = await redisPoller.pollTasks()
      expect(first).toHaveLength(1)

      // sismember now returns 1 for known task
      redis.sismember = vi.fn().mockResolvedValue(1)
      const second = await redisPoller.pollTasks()
      expect(second).toHaveLength(0)
    })

    it('returns empty array when no new tasks', async () => {
      mockNotion.databases.query.mockResolvedValue({ results: [] })
      const events = await poller.pollTasks()
      expect(events).toEqual([])
    })

    it('handles Notion API rate limit (429) — backs off using Retry-After header', async () => {
      const rateLimitError = Object.assign(new Error('Rate limited'), {
        status: 429,
        headers: { 'retry-after': '30' },
      })
      mockNotion.databases.query.mockRejectedValue(rateLimitError)

      await expect(poller.pollTasks()).rejects.toThrow(RateLimitError)

      try {
        await poller.pollTasks()
      } catch (err) {
        expect(err).toBeInstanceOf(RateLimitError)
        expect((err as RateLimitError).retryAfterMs).toBe(30_000)
      }
    })

    it('handles Notion API errors gracefully', async () => {
      mockNotion.databases.query.mockRejectedValue(new Error('Network error'))
      const events = await poller.pollTasks()
      expect(events).toEqual([])
    })

    it('extracts task metadata (title, priority, tags, linked issues)', async () => {
      const task = createMockNotionTask({
        id: 'meta-1',
        properties: {
          Name: { title: [{ plain_text: 'Fix bug' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'High' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
      }) as unknown as NotionPage

      // Add extra properties that exist on the real type
      ;(task.properties as Record<string, unknown>).Tags = {
        multi_select: [{ name: 'frontend' }, { name: 'bug' }],
      }
      ;(task.properties as Record<string, unknown>)['Linked Issues'] = {
        relation: [{ id: 'issue-1' }, { id: 'issue-2' }],
      }

      mockNotion.databases.query.mockResolvedValue({ results: [task] })
      const events = await poller.pollTasks()

      expect(events[0].payload.title).toBe('Fix bug')
      expect(events[0].payload.priority).toBe(3)
      expect(events[0].payload.tags).toEqual(['frontend', 'bug'])
      expect(events[0].payload.linkedIssues).toEqual(['issue-1', 'issue-2'])
    })

    it('maps Notion page ID to stable identifier', async () => {
      const task = createMockNotionTask({ id: 'page-abc-123' }) as unknown as NotionPage
      mockNotion.databases.query.mockResolvedValue({ results: [task] })

      const events = await poller.pollTasks()
      expect(events[0].payload.notionPageId).toBe('page-abc-123')
      expect(events[0].idempotencyKey).toBe('NEW_TASK:notion:page-abc-123')
    })
  })

  describe('detectChanges', () => {
    it('detects newly assigned tasks', async () => {
      const task = createMockNotionTask({ id: 'new-task-1' }) as unknown as NotionPage
      const result = await poller.detectChanges([task])
      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('new-task-1')
    })

    it('does not re-emit tasks already in pipeline (checks DB)', async () => {
      const redis = createMockRedis()
      const redisPoller = new NotionPoller({
        notionClient: mockNotion,
        redis,
        config: DEFAULT_CONFIG,
      })

      const task = createMockNotionTask({ id: 'existing-task' }) as unknown as NotionPage

      // Mark as known
      redis.sismember = vi.fn().mockResolvedValue(1)

      const result = await redisPoller.detectChanges([task])
      expect(result).toHaveLength(0)
    })
  })

  describe('priority filtering', () => {
    it('assigns priority weight: Urgent=4, High=3, Medium=2, Low=1', () => {
      expect(PRIORITY_WEIGHTS).toEqual({
        Urgent: 4,
        High: 3,
        Medium: 2,
        Low: 1,
      })

      const urgent = createMockNotionTask({
        properties: {
          Name: { title: [{ plain_text: 'U' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'Urgent' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
      }) as unknown as NotionPage
      expect(poller.getPriorityWeight(urgent)).toBe(4)

      const high = createMockNotionTask({
        properties: {
          Name: { title: [{ plain_text: 'H' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'High' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
      }) as unknown as NotionPage
      expect(poller.getPriorityWeight(high)).toBe(3)

      const medium = createMockNotionTask({
        properties: {
          Name: { title: [{ plain_text: 'M' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'Medium' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
      }) as unknown as NotionPage
      expect(poller.getPriorityWeight(medium)).toBe(2)

      const low = createMockNotionTask({
        properties: {
          Name: { title: [{ plain_text: 'L' }] },
          Status: { status: { name: 'Not Started' } },
          Priority: { select: { name: 'Low' } },
          Assignee: { people: [{ name: 'C Byrne' }] },
        },
      }) as unknown as NotionPage
      expect(poller.getPriorityWeight(low)).toBe(1)
    })
  })
})
