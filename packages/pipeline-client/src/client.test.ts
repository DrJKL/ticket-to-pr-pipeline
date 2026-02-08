import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { PipelineClient } from './client.js'
import { PipelineAPIError } from './errors.js'
import type { Ticket } from '@pipeline/shared'

const mockTicket: Ticket = {
  id: 'test-id-123',
  notion_page_id: 'notion-123',
  github_issue_url: null,
  github_issue_id: null,
  github_issue_repo: null,
  state: 'INTAKE',
  previous_state: null,
  state_changed_at: new Date(),
  title: 'Test Ticket',
  source: 'notion',
  github_pr_url: null,
  github_pr_number: null,
  github_repo: null,
  notion_status: null,
  notion_synced_at: null,
  notion_sync_error: null,
  agent_vm_id: null,
  origin_context: null,
  last_context: null,
  created_at: new Date(),
  updated_at: new Date(),
  completed_at: null,
  metadata: {},
  locked_by: null,
  locked_at: null,
  lock_expires_at: null,
  branch: null,
  working_repo: null,
}

describe('PipelineClient', () => {
  let client: PipelineClient
  let originalFetch: typeof global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    originalFetch = global.fetch
    mockFetch = vi.fn()
    global.fetch = mockFetch

    process.env.PIPELINE_API_KEY = 'test-api-key'
    process.env.PIPELINE_API_URL = 'https://api.example.com'

    client = new PipelineClient({
      apiUrl: 'https://api.example.com',
      agentId: 'test-agent',
    })
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete process.env.PIPELINE_API_KEY
    delete process.env.PIPELINE_API_URL
    vi.restoreAllMocks()
  })

  describe('createTicket', () => {
    it('calls POST /v1/tickets with correct payload including context', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      const input = {
        notion_page_id: 'notion-page-123',
        title: 'New Ticket',
        source: 'github' as const,
        metadata: { priority: 'high' },
      }

      await client.createTicket(input)

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets',
        expect.objectContaining({
          method: 'POST',
        })
      )

      // Verify body includes context
      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.notion_page_id).toBe('notion-page-123')
      expect(body.title).toBe('New Ticket')
      expect(body.context).toBeDefined()
      expect(body.context.hostname).toBeDefined()
      expect(body.context.cwd).toBeDefined()
      expect(body.context.repo_path).toBeDefined()
    })

    it('does not include context when disableContextCapture is true', async () => {
      const noContextClient = new PipelineClient({
        apiUrl: 'https://api.example.com',
        agentId: 'test-agent',
        disableContextCapture: true,
      })

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await noContextClient.createTicket({ notion_page_id: 'test-123', source: 'notion' })

      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.context).toBeNull()
    })
  })

  describe('getTicket', () => {
    it('calls GET /v1/tickets/:id', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await client.getTicket('ticket-id-456')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-id-456',
        expect.objectContaining({ method: 'GET' })
      )
    })
  })

  describe('findByNotionId', () => {
    it('returns null on 404', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: () => Promise.resolve({ message: 'Not found' }),
      })

      const result = await client.findByNotionId('nonexistent')
      expect(result).toBeNull()
    })
  })

  describe('listTickets', () => {
    it('calls GET /v1/tickets with no params', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tickets: [], total: 0, limit: 50, offset: 0 }),
      })

      await client.listTickets()

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('includes query params when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tickets: [], total: 0, limit: 10, offset: 20 }),
      })

      await client.listTickets({ state: 'RESEARCH', limit: 10, offset: 20 })

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets?state=RESEARCH&limit=10&offset=20',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('returns the list response', async () => {
      const response = { tickets: [mockTicket], total: 1, limit: 50, offset: 0 }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(response),
      })

      const result = await client.listTickets()

      expect(result).toEqual(response)
    })
  })

  describe('transitionState', () => {
    it('calls POST /v1/tickets/:id/transition with reason and context', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await client.transitionState('ticket-123', 'RESEARCH', 'intake completed')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/transition',
        expect.objectContaining({
          method: 'POST',
        })
      )

      // Verify body includes context
      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.to_state).toBe('RESEARCH')
      expect(body.reason).toBe('intake completed')
      expect(body.context).toBeDefined()
      expect(body.context.hostname).toBeDefined()
    })

    it('returns the updated ticket', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ...mockTicket, state: 'RESEARCH' }),
      })

      const result = await client.transitionState('ticket-123', 'RESEARCH')

      expect(result.state).toBe('RESEARCH')
    })

    it('does not include context when disableContextCapture is true', async () => {
      const noContextClient = new PipelineClient({
        apiUrl: 'https://api.example.com',
        agentId: 'test-agent',
        disableContextCapture: true,
      })

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await noContextClient.transitionState('ticket-123', 'RESEARCH')

      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.context).toBeNull()
    })
  })

  describe('updateTicketState', () => {
    it('is an alias for transitionState', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await client.updateTicketState('ticket-123', 'PLANNING', 'test reason')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/transition',
        expect.objectContaining({
          method: 'POST',
        })
      )

      // Verify body includes context (since it calls transitionState)
      const call = mockFetch.mock.calls[0]
      const body = JSON.parse(call[1].body)
      expect(body.to_state).toBe('PLANNING')
      expect(body.reason).toBe('test reason')
      expect(body.context).toBeDefined()
    })
  })

  describe('setPRCreated', () => {
    it('calls POST /v1/tickets/:id/pr with PR URL', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      })

      await client.setPRCreated('ticket-123', 'https://github.com/owner/repo/pull/42')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/pr',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ pr_url: 'https://github.com/owner/repo/pull/42' }),
        })
      )
    })
  })

  describe('registerBranch', () => {
    it('calls POST /v1/tickets/:id/branch with branch and repo', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await client.registerBranch('ticket-123', 'feat/my-branch', 'owner/repo')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/branch',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ branch: 'feat/my-branch', repo: 'owner/repo' }),
        })
      )
    })

    it('returns the updated ticket', async () => {
      const updatedTicket = { ...mockTicket, branch: 'feat/my-branch', working_repo: 'owner/repo' }
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(updatedTicket),
      })

      const result = await client.registerBranch('ticket-123', 'feat/my-branch', 'owner/repo')
      expect(result.branch).toBe('feat/my-branch')
      expect(result.working_repo).toBe('owner/repo')
    })
  })

  describe('configuration', () => {
    it('uses apiKey from config over environment variable', async () => {
      const clientWithKey = new PipelineClient({
        apiUrl: 'https://api.example.com',
        apiKey: 'config-api-key',
        agentId: 'test-agent',
      })

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await clientWithKey.getTicket('test-id')

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer config-api-key',
          }),
        })
      )
    })

    it('uses PIPELINE_API_URL env var when apiUrl not provided', async () => {
      delete process.env.PIPELINE_API_KEY
      process.env.PIPELINE_API_URL = 'https://env.example.com'

      const clientFromEnv = new PipelineClient({
        apiKey: 'test-key',
        agentId: 'test-agent',
      })

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await clientFromEnv.getTicket('test-id')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://env.example.com/v1/tickets/test-id',
        expect.any(Object)
      )
    })

    it('defaults to localhost when no URL provided', async () => {
      delete process.env.PIPELINE_API_URL

      const clientDefault = new PipelineClient({
        apiKey: 'test-key',
        agentId: 'test-agent',
      })

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      await clientDefault.getTicket('test-id')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api-gateway-856475788601.us-central1.run.app/v1/tickets/test-id',
        expect.any(Object)
      )
    })
  })

  describe('error handling', () => {
    it('throws PipelineAPIError on non-ok response', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: () => Promise.resolve({ message: 'Invalid request' }),
      })

      await expect(client.getTicket('test-id')).rejects.toThrow(PipelineAPIError)
    })
  })
})

describe('PipelineAPIError', () => {
  it('has correct name property', () => {
    const error = new PipelineAPIError(400, 'Bad request')
    expect(error.name).toBe('PipelineAPIError')
  })

  it('stores status and message', () => {
    const error = new PipelineAPIError(503, 'Service unavailable')
    expect(error.status).toBe(503)
    expect(error.message).toBe('Service unavailable')
  })
})

describe('Locking methods', () => {
  let client: PipelineClient
  let originalFetch: typeof global.fetch
  let mockFetch: ReturnType<typeof vi.fn>

  beforeEach(() => {
    originalFetch = global.fetch
    mockFetch = vi.fn()
    global.fetch = mockFetch

    process.env.PIPELINE_API_KEY = 'test-api-key'
    process.env.PIPELINE_API_URL = 'https://api.example.com'

    client = new PipelineClient({
      apiUrl: 'https://api.example.com',
      agentId: 'test-agent',
    })
  })

  afterEach(() => {
    global.fetch = originalFetch
    delete process.env.PIPELINE_API_KEY
    delete process.env.PIPELINE_API_URL
    client.stopAllAutoHeartbeats()
    vi.restoreAllMocks()
  })

  describe('claimTicket', () => {
    it('calls POST /v1/tickets/claim with default options', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({ ticket: mockTicket, lease_expires_at: '2026-02-03T12:00:00Z' }),
      })

      await client.claimTicket()

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/claim',
        expect.objectContaining({
          method: 'POST',
        })
      )
    })

    it('passes preferred states when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ticket: mockTicket, lease_expires_at: null }),
      })

      await client.claimTicket({ preferredStates: ['INTAKE', 'RESEARCH'] })

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: JSON.stringify({
            preferred_states: ['INTAKE', 'RESEARCH'],
            lease_duration: undefined,
          }),
        })
      )
    })

    it('returns null ticket on 204 response', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 204,
        json: () => Promise.resolve({ message: 'No content' }),
      })

      const result = await client.claimTicket()

      expect(result.ticket).toBeNull()
    })
  })

  describe('heartbeat', () => {
    it('calls POST /v1/tickets/:id/heartbeat', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ renewed: true, expires_at: '2026-02-03T12:00:00Z' }),
      })

      await client.heartbeat('ticket-123')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/heartbeat',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('passes extension when provided', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ renewed: true, expires_at: '2026-02-03T12:00:00Z' }),
      })

      await client.heartbeat('ticket-123', '1 hour')

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: JSON.stringify({ extension: '1 hour' }),
        })
      )
    })

    it('returns renewed status and expiration', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ renewed: true, expires_at: '2026-02-03T12:00:00Z' }),
      })

      const result = await client.heartbeat('ticket-123')

      expect(result.renewed).toBe(true)
      expect(result.expires_at).toBe('2026-02-03T12:00:00Z')
    })
  })

  describe('releaseLock', () => {
    it('calls POST /v1/tickets/:id/release', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ released: true }),
      })

      await client.releaseLock('ticket-123')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/release',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('returns released status', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ released: true }),
      })

      const result = await client.releaseLock('ticket-123')

      expect(result.released).toBe(true)
    })
  })

  describe('getLockInfo', () => {
    it('calls GET /v1/tickets/:id/lock', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            locked_by: 'agent-123',
            locked_at: '2026-02-03T11:00:00Z',
            lock_expires_at: '2026-02-03T11:30:00Z',
            is_locked: true,
          }),
      })

      await client.getLockInfo('ticket-123')

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/lock',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('returns lock info', async () => {
      const lockInfo = {
        locked_by: 'agent-123',
        locked_at: '2026-02-03T11:00:00Z',
        lock_expires_at: '2026-02-03T11:30:00Z',
        is_locked: true,
      }

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(lockInfo),
      })

      const result = await client.getLockInfo('ticket-123')

      expect(result).toEqual(lockInfo)
    })
  })

  describe('autoHeartbeat', () => {
    it('starts and stops auto heartbeat', async () => {
      vi.useFakeTimers()

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ renewed: true, expires_at: null }),
      })

      client.startAutoHeartbeat('ticket-123', 1000)

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).toHaveBeenCalledTimes(1)

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).toHaveBeenCalledTimes(2)

      client.stopAutoHeartbeat('ticket-123')

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).toHaveBeenCalledTimes(2)

      vi.useRealTimers()
    })

    it('stopAllAutoHeartbeats stops all intervals', async () => {
      vi.useFakeTimers()

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ renewed: true, expires_at: null }),
      })

      client.startAutoHeartbeat('ticket-1', 1000)
      client.startAutoHeartbeat('ticket-2', 1000)

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).toHaveBeenCalledTimes(2)

      client.stopAllAutoHeartbeats()

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).toHaveBeenCalledTimes(2)

      vi.useRealTimers()
    })

    it('releaseLock stops auto heartbeat', async () => {
      vi.useFakeTimers()

      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ released: true }),
      })

      client.startAutoHeartbeat('ticket-123', 1000)
      await client.releaseLock('ticket-123')

      mockFetch.mockClear()

      await vi.advanceTimersByTimeAsync(1000)
      expect(mockFetch).not.toHaveBeenCalled()

      vi.useRealTimers()
    })
  })
})
