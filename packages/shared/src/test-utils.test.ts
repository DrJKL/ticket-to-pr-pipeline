import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  createMockTicket,
  createMockAgentContext,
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

  it('sets context fields to null by default', () => {
    const ticket = createMockTicket()

    expect(ticket.origin_context).toBeNull()
    expect(ticket.last_context).toBeNull()
  })

  it('allows setting origin_context', () => {
    const context = createMockAgentContext({ hostname: 'test-host', vm_id: 'test-vm' })
    const ticket = createMockTicket({ origin_context: context })

    expect(ticket.origin_context).toEqual(context)
    expect(ticket.origin_context?.hostname).toBe('test-host')
    expect(ticket.origin_context?.vm_id).toBe('test-vm')
  })

  it('allows setting last_context', () => {
    const context = createMockAgentContext({ hostname: 'last-host' })
    const ticket = createMockTicket({ last_context: context })

    expect(ticket.last_context).toEqual(context)
    expect(ticket.last_context?.hostname).toBe('last-host')
  })

  it('allows setting both contexts independently', () => {
    const originContext = createMockAgentContext({ hostname: 'origin', vm_id: 'vm1' })
    const lastContext = createMockAgentContext({ hostname: 'last', vm_id: 'vm2' })
    const ticket = createMockTicket({
      origin_context: originContext,
      last_context: lastContext,
    })

    expect(ticket.origin_context?.hostname).toBe('origin')
    expect(ticket.last_context?.hostname).toBe('last')
    expect(ticket.origin_context?.vm_id).toBe('vm1')
    expect(ticket.last_context?.vm_id).toBe('vm2')
  })
})

describe('createMockAgentContext', () => {
  it('creates context with default values', () => {
    const context = createMockAgentContext()

    expect(context.hostname).toBe('test-host')
    expect(context.cwd).toBe('/home/test/project')
    expect(context.repo_path).toBe('/home/test/project')
    expect(context.timestamp).toBeDefined()
  })

  it('allows overriding all properties', () => {
    const context = createMockAgentContext({
      hostname: 'custom-host',
      vm_id: 'custom-vm',
      cwd: '/custom/path',
      repo_path: '/custom/repo',
      timestamp: '2026-02-05T00:00:00Z',
    })

    expect(context.hostname).toBe('custom-host')
    expect(context.vm_id).toBe('custom-vm')
    expect(context.cwd).toBe('/custom/path')
    expect(context.repo_path).toBe('/custom/repo')
    expect(context.timestamp).toBe('2026-02-05T00:00:00Z')
  })

  it('vm_id is undefined when not provided', () => {
    const context = createMockAgentContext()

    expect(context.vm_id).toBeUndefined()
  })

  it('vm_id is set when provided', () => {
    const context = createMockAgentContext({ vm_id: 'my-vm' })

    expect(context.vm_id).toBe('my-vm')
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

    it('creates ticket with context', () => {
      const ticket = TEST_FIXTURES.tickets.withContext()

      expect(ticket.state).toBe('RESEARCH')
      expect(ticket.title).toBe('Ticket With Context')
      expect(ticket.origin_context).not.toBeNull()
      expect(ticket.last_context).not.toBeNull()
      expect(ticket.origin_context?.hostname).toBe('origin-host')
      expect(ticket.origin_context?.vm_id).toBe('origin')
      expect(ticket.last_context?.hostname).toBe('last-host')
      expect(ticket.last_context?.vm_id).toBe('last')
    })
  })

  describe('agentContext factories', () => {
    it('creates desktop context', () => {
      const context = TEST_FIXTURES.agentContext.desktop()

      expect(context.hostname).toBe('desktop-ubuntu')
      expect(context.vm_id).toBe('desktop')
      expect(context.cwd).toContain('/home')
      expect(context.repo_path).toBeDefined()
    })

    it('creates remote VM context', () => {
      const context = TEST_FIXTURES.agentContext.remoteVm()

      expect(context.hostname).toBe('gjp8.internal')
      expect(context.vm_id).toBe('gjp8')
      expect(context.cwd).toContain('worktrees')
    })

    it('creates context without VM ID', () => {
      const context = TEST_FIXTURES.agentContext.noVmId()

      expect(context.hostname).toBe('anonymous-host')
      expect(context.vm_id).toBeUndefined()
    })

    it('context factories create unique timestamps', () => {
      const context1 = TEST_FIXTURES.agentContext.desktop()
      const context2 = TEST_FIXTURES.agentContext.desktop()

      // Timestamps should both be defined (might be same if called quickly)
      expect(context1.timestamp).toBeDefined()
      expect(context2.timestamp).toBeDefined()
    })
  })
})
