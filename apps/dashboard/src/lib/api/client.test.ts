import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { listTickets, getTicket, checkHealth, ApiError } from './client'
import type { Ticket, TicketListResponse } from './types'

const mockTicket: Ticket = {
  id: 'test-ticket-123',
  notion_page_id: 'notion-123',
  github_issue_url: null,
  github_issue_id: null,
  github_issue_repo: null,
  github_pr_url: null,
  github_pr_number: null,
  github_repo: null,
  state: 'INTAKE',
  previous_state: null,
  state_changed_at: '2024-01-15T12:00:00Z',
  notion_status: null,
  notion_synced_at: null,
  notion_sync_error: null,
  title: 'Test Ticket',
  source: 'notion',
  agent_vm_id: null,
  origin_context: null,
  last_context: null,
  created_at: '2024-01-15T10:00:00Z',
  updated_at: '2024-01-15T12:00:00Z',
  completed_at: null,
  metadata: {},
  branch: null,
  working_repo: null,
}

describe('API Client', () => {
  const originalFetch = global.fetch

  beforeEach(() => {
    global.fetch = vi.fn()
  })

  afterEach(() => {
    global.fetch = originalFetch
  })

  describe('listTickets', () => {
    it('fetches tickets successfully', async () => {
      const mockResponse: TicketListResponse = {
        tickets: [mockTicket],
        total: 1,
        limit: 100,
        offset: 0,
      }

      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      const result = await listTickets()

      expect(result).toEqual(mockResponse)
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/tickets'),
        expect.objectContaining({
          headers: { 'Content-Type': 'application/json' },
        })
      )
    })

    it('applies state filter correctly', async () => {
      const mockResponse: TicketListResponse = {
        tickets: [mockTicket],
        total: 1,
        limit: 100,
        offset: 0,
      }

      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      await listTickets({ state: 'INTAKE' })

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('state=INTAKE'),
        expect.anything()
      )
    })

    it('applies pagination params correctly', async () => {
      const mockResponse: TicketListResponse = {
        tickets: [],
        total: 0,
        limit: 10,
        offset: 20,
      }

      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockResponse),
      })

      await listTickets({ limit: 10, offset: 20 })

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('limit=10'),
        expect.anything()
      )
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('offset=20'),
        expect.anything()
      )
    })

    it('throws ApiError on non-ok response', async () => {
      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      })

      await expect(listTickets()).rejects.toThrow(ApiError)
    })
  })

  describe('getTicket', () => {
    it('fetches a single ticket by ID', async () => {
      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      })

      const result = await getTicket('test-ticket-123')

      expect(result).toEqual(mockTicket)
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/tickets/test-ticket-123'),
        expect.anything()
      )
    })

    it('throws ApiError for non-existent ticket', async () => {
      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      })

      await expect(getTicket('nonexistent')).rejects.toThrow(ApiError)
    })
  })

  describe('checkHealth', () => {
    it('returns healthy status when API returns ok', async () => {
      // API returns { status: 'ok' }, client normalizes to { status: 'healthy' }
      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ status: 'ok', timestamp: '2024-01-15T12:00:00Z' }),
      })

      const result = await checkHealth()

      expect(result).toEqual({ status: 'healthy', timestamp: '2024-01-15T12:00:00Z' })
      // Health endpoint is at root, not under /public
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/health$/),
        expect.anything()
      )
    })

    it('throws error when API is down', async () => {
      ;(global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
      })

      await expect(checkHealth()).rejects.toThrow(ApiError)
    })
  })
})
