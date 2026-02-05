import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import DashboardView from './DashboardView.vue'
import * as client from '@/lib/api/client'
import type { Ticket, TicketListResponse, HealthResponse } from '@/lib/api/types'

vi.mock('@/lib/api/client', () => ({
  listTickets: vi.fn(),
  checkHealth: vi.fn(),
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string
    ) {
      super(message)
    }
  },
}))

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

const mockTicketResponse: TicketListResponse = {
  tickets: [mockTicket],
  total: 1,
  limit: 100,
  offset: 0,
}

const mockHealthResponse: HealthResponse = {
  status: 'healthy',
  timestamp: '2024-01-15T12:00:00Z',
}

describe('DashboardView', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-15T12:30:00Z'))
    vi.mocked(client.listTickets).mockResolvedValue(mockTicketResponse)
    vi.mocked(client.checkHealth).mockResolvedValue(mockHealthResponse)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('renders dashboard header', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('Pipeline Dashboard')
  })

  it('fetches and displays tickets on mount', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(client.listTickets).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Test Ticket')
  })

  it('shows healthy API status indicator', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(client.checkHealth).toHaveBeenCalled()
    expect(wrapper.text()).toContain('API')
  })

  it('shows unhealthy API status when health check fails', async () => {
    vi.mocked(client.checkHealth).mockRejectedValue(new Error('Network error'))

    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('API')
  })

  it('displays loading state initially', () => {
    vi.mocked(client.listTickets).mockImplementation(() => new Promise(() => {}))

    const wrapper = mount(DashboardView)

    expect(wrapper.text()).toContain('Loading')
  })

  it('displays error state when API fails', async () => {
    vi.mocked(client.listTickets).mockRejectedValue(new Error('API Error'))

    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('Failed to load tickets')
  })

  it('displays empty state when no tickets', async () => {
    vi.mocked(client.listTickets).mockResolvedValue({
      tickets: [],
      total: 0,
      limit: 100,
      offset: 0,
    })

    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('No tickets found')
  })

  it('shows ticket count in footer', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toMatch(/Showing 1\s+of 1 tickets/)
  })

  it('has refresh button', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    const refreshButton = wrapper.find('button')
    expect(refreshButton.exists()).toBe(true)
    expect(wrapper.text()).toContain('Refresh')
  })

  it('refreshes tickets when refresh button clicked', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    vi.mocked(client.listTickets).mockClear()

    const buttons = wrapper.findAll('button')
    const refreshButton = buttons.find((btn) => btn.text().includes('Refresh'))
    await refreshButton?.trigger('click')
    await flushPromises()

    expect(client.listTickets).toHaveBeenCalled()
  })

  it('has auto-refresh toggle', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('Auto')
  })

  it('shows state summary cards', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('Intake')
  })

  it('shows state filter', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toContain('Filter by state')
  })

  it('shows countdown timer with auto-refresh', async () => {
    const wrapper = mount(DashboardView)
    await flushPromises()

    expect(wrapper.text()).toMatch(/\(\d+s\)/)
  })
})
