import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import TicketCard from './TicketCard.vue'
import type { Ticket } from '@/lib/api/types'

const mockTicket: Ticket = {
  id: 'test-ticket-123456789',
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
  title: 'Test Ticket Title',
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

describe('TicketCard', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-15T12:30:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders ticket title', () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    expect(wrapper.text()).toContain('Test Ticket Title')
  })

  it('renders truncated ticket ID', () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    expect(wrapper.text()).toContain('test-tic')
  })

  it('renders state badge', () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    expect(wrapper.text()).toContain('Intake')
  })

  it('renders relative time', () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    expect(wrapper.text()).toContain('30m ago')
  })

  it('emits click event when clicked', async () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    await wrapper.find('div').trigger('click')

    expect(wrapper.emitted('click')).toBeTruthy()
    expect(wrapper.emitted('click')![0]).toEqual([mockTicket])
  })

  it('shows Notion link for notion source tickets', () => {
    const wrapper = mount(TicketCard, {
      props: { ticket: mockTicket },
    })

    const links = wrapper.findAll('a')
    const notionLink = links.find((link) => link.attributes('href')?.includes('notion.so'))
    expect(notionLink).toBeDefined()
  })

  it('shows PR link when github_pr_url is present', () => {
    const ticketWithPR: Ticket = {
      ...mockTicket,
      github_pr_url: 'https://github.com/org/repo/pull/123',
    }

    const wrapper = mount(TicketCard, {
      props: { ticket: ticketWithPR },
    })

    const links = wrapper.findAll('a')
    const prLink = links.find((link) => link.attributes('href')?.includes('github.com'))
    expect(prLink).toBeDefined()
  })

  it('shows fallback title when title is null', () => {
    const ticketWithoutTitle: Ticket = {
      ...mockTicket,
      title: null,
    }

    const wrapper = mount(TicketCard, {
      props: { ticket: ticketWithoutTitle },
    })

    expect(wrapper.text()).toContain('Ticket test-tic')
  })

  it('shows GitHub issue link for github source tickets', () => {
    const githubTicket: Ticket = {
      ...mockTicket,
      source: 'github',
      notion_page_id: null,
      github_issue_url: 'https://github.com/org/repo/issues/456',
    }

    const wrapper = mount(TicketCard, {
      props: { ticket: githubTicket },
    })

    const links = wrapper.findAll('a')
    const githubLink = links.find((link) => link.attributes('href')?.includes('github.com'))
    expect(githubLink).toBeDefined()
  })
})
