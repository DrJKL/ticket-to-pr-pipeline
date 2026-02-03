import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  createMockTicket,
  resetTicketCounter,
  createMockQueryResult,
  createMockPool,
  TEST_FIXTURES,
} from './test-utils.js'

describe('createMockTicket', () => {
  beforeEach(() => {
    resetTicketCounter()
  })

  it('creates ticket with default values', () => {
    const ticket = createMockTicket()

    expect(ticket.id).toBe('test-ticket-1')
    expect(ticket.state).toBe('INTAKE')
    expect(ticket.source).toBe('notion')
    expect(ticket.title).toBe('Test Ticket 1')
    expect(ticket.notion_page_id).toBe('notion-page-1')
  })

  it('increments ticket counter for unique IDs', () => {
    const ticket1 = createMockTicket()
    const ticket2 = createMockTicket()

    expect(ticket1.id).toBe('test-ticket-1')
    expect(ticket2.id).toBe('test-ticket-2')
    expect(ticket1.notion_page_id).toBe('notion-page-1')
    expect(ticket2.notion_page_id).toBe('notion-page-2')
  })

  it('allows overriding all properties', () => {
    const ticket = createMockTicket({
      id: 'custom-id',
      notion_page_id: 'custom-notion-id',
      github_issue_url: 'https://github.com/org/repo/issues/1',
      github_issue_id: 1,
      github_issue_repo: 'org/repo',
      state: 'PR_CREATED',
      title: 'Custom Title',
      github_pr_url: 'https://github.com/org/repo/pull/42',
      github_pr_number: 42,
      github_repo: 'org/repo',
      source: 'github',
      agent_vm_id: 'agent-123',
      metadata: { custom: 'data' },
    })

    expect(ticket.id).toBe('custom-id')
    expect(ticket.notion_page_id).toBe('custom-notion-id')
    expect(ticket.github_issue_url).toBe('https://github.com/org/repo/issues/1')
    expect(ticket.github_issue_id).toBe(1)
    expect(ticket.github_issue_repo).toBe('org/repo')
    expect(ticket.state).toBe('PR_CREATED')
    expect(ticket.title).toBe('Custom Title')
    expect(ticket.github_pr_url).toBe('https://github.com/org/repo/pull/42')
    expect(ticket.github_pr_number).toBe(42)
    expect(ticket.github_repo).toBe('org/repo')
    expect(ticket.source).toBe('github')
    expect(ticket.agent_vm_id).toBe('agent-123')
    expect(ticket.metadata).toEqual({ custom: 'data' })
  })

  it('sets null values for optional github fields by default', () => {
    const ticket = createMockTicket()

    expect(ticket.github_issue_url).toBeNull()
    expect(ticket.github_issue_id).toBeNull()
    expect(ticket.github_issue_repo).toBeNull()
    expect(ticket.github_pr_url).toBeNull()
    expect(ticket.github_pr_number).toBeNull()
    expect(ticket.github_repo).toBeNull()
    expect(ticket.agent_vm_id).toBeNull()
  })

  it('sets timestamps to current date', () => {
    const before = new Date()
    const ticket = createMockTicket()
    const after = new Date()

    expect(ticket.created_at.getTime()).toBeGreaterThanOrEqual(before.getTime())
    expect(ticket.created_at.getTime()).toBeLessThanOrEqual(after.getTime())
    expect(ticket.updated_at.getTime()).toBeGreaterThanOrEqual(before.getTime())
    expect(ticket.state_changed_at.getTime()).toBeGreaterThanOrEqual(before.getTime())
  })

  it('sets completed_at and previous_state to null', () => {
    const ticket = createMockTicket()

    expect(ticket.completed_at).toBeNull()
    expect(ticket.previous_state).toBeNull()
  })

  it('sets lock fields to null', () => {
    const ticket = createMockTicket()

    expect(ticket.locked_by).toBeNull()
    expect(ticket.locked_at).toBeNull()
    expect(ticket.lock_expires_at).toBeNull()
  })
})

describe('resetTicketCounter', () => {
  it('resets counter to 0', () => {
    createMockTicket()
    createMockTicket()
    resetTicketCounter()
    const ticket = createMockTicket()

    expect(ticket.id).toBe('test-ticket-1')
  })
})

describe('createMockQueryResult', () => {
  it('creates result with provided rows', () => {
    const rows = [{ id: '1' }, { id: '2' }]
    const result = createMockQueryResult(rows)

    expect(result.rows).toEqual(rows)
    expect(result.rowCount).toBe(2)
  })

  it('creates result with empty rows', () => {
    const result = createMockQueryResult([])

    expect(result.rows).toEqual([])
    expect(result.rowCount).toBe(0)
  })

  it('sets default command and oid', () => {
    const result = createMockQueryResult([{ id: '1' }])

    expect(result.command).toBe('SELECT')
    expect(result.oid).toBe(0)
    expect(result.fields).toEqual([])
  })
})

describe('createMockPool', () => {
  it('creates pool with query mock', () => {
    const pool = createMockPool(vi)

    expect(pool.query).toBeDefined()
    expect(typeof pool.query).toBe('function')
  })

  it('creates pool with end mock', async () => {
    const pool = createMockPool(vi)

    await expect(pool.end()).resolves.toBeUndefined()
  })

  it('query mock can be configured', async () => {
    const pool = createMockPool(vi)
    pool.query.mockResolvedValue({ rows: [{ id: 'test' }] })

    const result = (await pool.query('SELECT * FROM tickets')) as {
      rows: unknown[]
    }

    expect(result.rows).toEqual([{ id: 'test' }])
  })
})

describe('TEST_FIXTURES', () => {
  beforeEach(() => {
    resetTicketCounter()
  })

  describe('static fixtures', () => {
    it('provides valid notion page id', () => {
      expect(TEST_FIXTURES.validNotionPageId).toBe('abc123def456')
    })

    it('provides valid ticket id', () => {
      expect(TEST_FIXTURES.validTicketId).toBe('550e8400-e29b-41d4-a716-446655440000')
    })

    it('provides valid PR URL', () => {
      expect(TEST_FIXTURES.validPRUrl).toBe('https://github.com/owner/repo/pull/123')
    })

    it('provides valid agent ID', () => {
      expect(TEST_FIXTURES.validAgentId).toBe('agent-test-001')
    })
  })

  describe('ticket factories', () => {
    it('creates intake ticket', () => {
      const ticket = TEST_FIXTURES.tickets.intake()
      expect(ticket.state).toBe('INTAKE')
      expect(ticket.title).toBe('Intake Ticket')
    })

    it('creates research ticket', () => {
      const ticket = TEST_FIXTURES.tickets.research()
      expect(ticket.state).toBe('RESEARCH')
      expect(ticket.title).toBe('Research Ticket')
    })

    it('creates planning ticket', () => {
      const ticket = TEST_FIXTURES.tickets.planning()
      expect(ticket.state).toBe('PLANNING')
      expect(ticket.title).toBe('Planning Ticket')
    })

    it('creates implementation ticket', () => {
      const ticket = TEST_FIXTURES.tickets.implementation()
      expect(ticket.state).toBe('IMPLEMENTATION')
      expect(ticket.title).toBe('Implementation Ticket')
    })

    it('creates prCreated ticket with PR data', () => {
      const ticket = TEST_FIXTURES.tickets.prCreated()
      expect(ticket.state).toBe('PR_CREATED')
      expect(ticket.title).toBe('PR Created Ticket')
      expect(ticket.github_pr_url).toBe('https://github.com/owner/repo/pull/42')
      expect(ticket.github_pr_number).toBe(42)
      expect(ticket.github_repo).toBe('owner/repo')
    })

    it('creates done ticket', () => {
      const ticket = TEST_FIXTURES.tickets.done()
      expect(ticket.state).toBe('DONE')
      expect(ticket.title).toBe('Done Ticket')
    })

    it('creates blocked ticket', () => {
      const ticket = TEST_FIXTURES.tickets.blocked()
      expect(ticket.state).toBe('BLOCKED')
      expect(ticket.title).toBe('Blocked Ticket')
    })

    it('ticket factories create unique tickets each call', () => {
      const ticket1 = TEST_FIXTURES.tickets.intake()
      const ticket2 = TEST_FIXTURES.tickets.intake()

      expect(ticket1.id).not.toBe(ticket2.id)
    })
  })
})
