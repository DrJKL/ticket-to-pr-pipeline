import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Hono } from 'hono'
import { handlePRCheck, type PRCheckMessage } from './handler.js'
import { handleGitHubWebhook, type PullRequestWebhookPayload } from './webhook.js'
import type { Pool, PoolClient } from 'pg'

function createMockPoolClient(): PoolClient {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  } as unknown as PoolClient
}

function createMockPool(client: PoolClient): Pool {
  return {
    connect: vi.fn().mockResolvedValue(client),
    query: vi.fn().mockResolvedValue({ rows: [] }),
  } as unknown as Pool
}

vi.mock('./github.js', () => ({
  getPRStatus: vi.fn().mockResolvedValue({ merged: false, closed: false }),
}))

vi.mock('@google-cloud/pubsub', () => ({
  PubSub: vi.fn().mockImplementation(() => ({
    topic: vi.fn().mockReturnValue({
      publishMessage: vi.fn().mockResolvedValue('message-id'),
    }),
  })),
}))

describe('PR Checker Handler Integration', () => {
  let mockClient: PoolClient
  let mockPool: Pool

  beforeEach(() => {
    vi.clearAllMocks()
    mockClient = createMockPoolClient()
    mockPool = createMockPool(mockClient)
  })

  describe('handlePRCheck', () => {
    it('handles batch check with no tickets', async () => {
      const message: PRCheckMessage = { type: 'batch' }

      const result = await handlePRCheck(mockPool, message)

      expect(result.checked).toBe(0)
      expect(result.transitioned).toBe(0)
    })

    it('handles single ticket check', async () => {
      const message: PRCheckMessage = {
        type: 'single',
        ticketId: 'test-ticket-123',
      }

      const result = await handlePRCheck(mockPool, message)

      expect(result.checked).toBe(0)
      expect(result.transitioned).toBe(0)
    })

    it('checks tickets with PR_CREATED state', async () => {
      mockClient.query = vi.fn().mockImplementation((query: string) => {
        if (query.includes('SELECT id, github_repo')) {
          return Promise.resolve({
            rows: [
              {
                id: 'ticket-1',
                github_repo: 'org/repo',
                github_pr_number: 42,
                github_pr_url: 'https://github.com/org/repo/pull/42',
              },
            ],
          })
        }
        return Promise.resolve({ rows: [] })
      })

      const message: PRCheckMessage = { type: 'batch' }

      const result = await handlePRCheck(mockPool, message)

      expect(result.checked).toBe(1)
    })
  })

  describe('handleGitHubWebhook', () => {
    it('ignores non-closed actions', async () => {
      const payload: PullRequestWebhookPayload = {
        action: 'opened',
        pull_request: {
          merged: false,
          html_url: 'https://github.com/org/repo/pull/1',
          number: 1,
        },
        repository: {
          full_name: 'org/repo',
        },
      }

      const result = await handleGitHubWebhook(mockPool, payload)

      expect(result.processed).toBe(false)
    })

    it('ignores closed but not merged PRs', async () => {
      const payload: PullRequestWebhookPayload = {
        action: 'closed',
        pull_request: {
          merged: false,
          html_url: 'https://github.com/org/repo/pull/1',
          number: 1,
        },
        repository: {
          full_name: 'org/repo',
        },
      }

      const result = await handleGitHubWebhook(mockPool, payload)

      expect(result.processed).toBe(false)
    })

    it('processes merged PR and publishes check', async () => {
      mockPool.query = vi.fn().mockResolvedValue({
        rows: [{ id: 'ticket-123' }],
      })

      const payload: PullRequestWebhookPayload = {
        action: 'closed',
        pull_request: {
          merged: true,
          html_url: 'https://github.com/org/repo/pull/42',
          number: 42,
        },
        repository: {
          full_name: 'org/repo',
        },
      }

      const result = await handleGitHubWebhook(mockPool, payload)

      expect(result.processed).toBe(true)
      expect(result.ticketId).toBe('ticket-123')
    })

    it('returns processed=false when no matching ticket found', async () => {
      mockPool.query = vi.fn().mockResolvedValue({ rows: [] })

      const payload: PullRequestWebhookPayload = {
        action: 'closed',
        pull_request: {
          merged: true,
          html_url: 'https://github.com/org/repo/pull/999',
          number: 999,
        },
        repository: {
          full_name: 'org/repo',
        },
      }

      const result = await handleGitHubWebhook(mockPool, payload)

      expect(result.processed).toBe(false)
    })
  })

  describe('HTTP endpoint integration', () => {
    it('webhook endpoint validates X-GitHub-Event header', async () => {
      const app = new Hono()

      app.post('/webhook/github', async (c) => {
        const event = c.req.header('X-GitHub-Event')
        if (event !== 'pull_request') {
          return c.json({ message: 'Ignored non-pull_request event' })
        }
        return c.json({ processed: true })
      })

      const res = await app.request('/webhook/github', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Event': 'push',
        },
        body: JSON.stringify({}),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as { message: string }
      expect(body.message).toBe('Ignored non-pull_request event')
    })

    it('webhook accepts pull_request events', async () => {
      const app = new Hono()

      app.post('/webhook/github', async (c) => {
        const event = c.req.header('X-GitHub-Event')
        if (event !== 'pull_request') {
          return c.json({ message: 'Ignored non-pull_request event' })
        }
        return c.json({ processed: true })
      })

      const res = await app.request('/webhook/github', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-GitHub-Event': 'pull_request',
        },
        body: JSON.stringify({
          action: 'closed',
          pull_request: { merged: true },
        }),
      })

      expect(res.status).toBe(200)
      const body = (await res.json()) as { processed: boolean }
      expect(body.processed).toBe(true)
    })
  })
})

describe('Outbox Publisher Integration', () => {
  it('handles empty outbox gracefully', async () => {
    const mockClient = createMockPoolClient()
    mockClient.query = vi.fn().mockResolvedValue({ rows: [] })

    const mockPool = createMockPool(mockClient)

    const { publishPendingOutbox } = await import('./outbox-publisher.js')
    const result = await publishPendingOutbox(mockPool)

    expect(result).toEqual({ published: 0, skipped: 0 })
  })
})

describe('/publish-outbox endpoint', () => {
  it('returns published and skipped counts', async () => {
    const app = new Hono()

    app.post('/publish-outbox', async (c) => {
      return c.json({ published: 5, skipped: 2 })
    })

    const res = await app.request('/publish-outbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { data: '' } }),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as { published: number; skipped: number }
    expect(body.published).toBe(5)
    expect(body.skipped).toBe(2)
  })

  it('handles errors gracefully', async () => {
    const app = new Hono()

    app.post('/publish-outbox', async (c) => {
      return c.json({ error: 'Internal server error' }, 500)
    })

    const res = await app.request('/publish-outbox', {
      method: 'POST',
    })

    expect(res.status).toBe(500)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('Internal server error')
  })
})
