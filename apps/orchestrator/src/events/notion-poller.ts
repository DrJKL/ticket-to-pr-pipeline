import { createLogger } from '@pipeline/logger'
import type { OrchestratorEvent } from '../types.js'

const logger = createLogger({ service: 'notion-poller' })

export const PRIORITY_WEIGHTS: Record<string, number> = {
  Urgent: 4,
  High: 3,
  Medium: 2,
  Low: 1,
}

export interface NotionPollerConfig {
  notionDatabaseId: string
  userId: string
  pollIntervalMs: number
}

export interface NotionClient {
  databases: {
    query: (args: Record<string, unknown>) => Promise<{ results: NotionPage[] }>
  }
}

export interface NotionPage {
  id: string
  properties: {
    Name: { title: { plain_text: string }[] }
    Status: { status: { name: string } }
    Priority: { select: { name: string } | null }
    Assignee: { people: { name: string }[] }
    Tags?: { multi_select?: { name: string }[] }
    'Linked Issues'?: { relation?: { id: string }[] }
  }
  created_time: string
  last_edited_time: string
}

export interface RedisClient {
  sadd: (key: string, ...members: string[]) => Promise<number>
  sismember: (key: string, member: string) => Promise<number>
}

interface NotionAPIError extends Error {
  status?: number
  headers?: Record<string, string>
  code?: string
}

let idCounter = 0

export class NotionPoller {
  private notionClient: NotionClient
  private redis: RedisClient | null
  private config: NotionPollerConfig
  private knownTasks = new Set<string>()

  constructor(opts: {
    notionClient: NotionClient
    redis?: RedisClient
    config: NotionPollerConfig
  }) {
    this.notionClient = opts.notionClient
    this.redis = opts.redis ?? null
    this.config = opts.config
  }

  async pollTasks(): Promise<OrchestratorEvent[]> {
    let results: NotionPage[]
    try {
      const response = await this.notionClient.databases.query({
        database_id: this.config.notionDatabaseId,
        filter: {
          and: [
            {
              property: 'Assignee',
              people: { contains: this.config.userId },
            },
            {
              or: [
                { property: 'Status', status: { equals: 'Not Started' } },
                { property: 'Status', status: { equals: 'In Progress' } },
              ],
            },
          ],
        },
      })
      results = response.results
    } catch (err: unknown) {
      const error = err as NotionAPIError
      if (error.status === 429) {
        const retryAfter = error.headers?.['retry-after']
        const waitMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : 60_000
        logger.warn({ retryAfterMs: waitMs }, 'Notion rate limited, backing off')
        throw new RateLimitError(waitMs)
      }
      logger.error({ err: error.message }, 'Notion API error')
      return []
    }

    const sorted = this.sortByPriorityAndRecency(results)
    const newTasks = await this.deduplicateTasks(sorted)

    return newTasks.map((page) => this.toEvent(page))
  }

  async detectChanges(pages: NotionPage[]): Promise<NotionPage[]> {
    const newlyAssigned: NotionPage[] = []
    for (const page of pages) {
      const inPipeline = await this.isInPipeline(page.id)
      if (!inPipeline) {
        newlyAssigned.push(page)
      }
    }
    return newlyAssigned
  }

  private sortByPriorityAndRecency(pages: NotionPage[]): NotionPage[] {
    return [...pages].sort((a, b) => {
      const pa = this.getPriorityWeight(a)
      const pb = this.getPriorityWeight(b)
      if (pb !== pa) return pb - pa
      return new Date(b.last_edited_time).getTime() - new Date(a.last_edited_time).getTime()
    })
  }

  getPriorityWeight(page: NotionPage): number {
    const name = page.properties.Priority?.select?.name
    if (!name) return 0
    return PRIORITY_WEIGHTS[name] ?? 0
  }

  private async deduplicateTasks(pages: NotionPage[]): Promise<NotionPage[]> {
    const newPages: NotionPage[] = []
    for (const page of pages) {
      if (this.redis) {
        const exists = await this.redis.sismember('notion:known_tasks', page.id)
        if (exists) continue
        await this.redis.sadd('notion:known_tasks', page.id)
      } else {
        if (this.knownTasks.has(page.id)) continue
        this.knownTasks.add(page.id)
      }
      newPages.push(page)
    }
    return newPages
  }

  private async isInPipeline(pageId: string): Promise<boolean> {
    if (this.redis) {
      const exists = await this.redis.sismember('notion:known_tasks', pageId)
      return exists === 1
    }
    return this.knownTasks.has(pageId)
  }

  private toEvent(page: NotionPage): OrchestratorEvent {
    idCounter++
    const title = page.properties.Name.title.map((t) => t.plain_text).join('')
    const priority = this.getPriorityWeight(page)
    const tags = page.properties.Tags?.multi_select?.map((t) => t.name) ?? []
    const linkedIssues = page.properties['Linked Issues']?.relation?.map((r) => r.id) ?? []

    logger.info({ pageId: page.id, title }, 'New Notion task detected')

    return {
      id: `notion-evt-${idCounter}`,
      type: 'NEW_TASK',
      source: 'notion',
      payload: {
        notionPageId: page.id,
        title,
        priority,
        tags,
        linkedIssues,
        status: page.properties.Status.status.name,
      },
      priority,
      idempotencyKey: `NEW_TASK:notion:${page.id}`,
      createdAt: new Date(),
    }
  }
}

export class RateLimitError extends Error {
  retryAfterMs: number
  constructor(retryAfterMs: number) {
    super(`Rate limited, retry after ${retryAfterMs}ms`)
    this.name = 'RateLimitError'
    this.retryAfterMs = retryAfterMs
  }
}
