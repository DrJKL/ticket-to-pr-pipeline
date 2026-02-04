import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockQuery = vi.fn().mockResolvedValue({ rows: [] })

vi.mock('@pipeline/db', () => ({
  getPool: () => ({
    query: mockQuery,
  }),
}))

vi.mock('@pipeline/logger', () => ({
  createLogger: () => ({
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }),
}))

import { logMutation, type AuditLogEntry } from './audit.service.js'

describe('audit.service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('logs mutation with all fields', async () => {
    const entry: AuditLogEntry = {
      agentId: 'agent-123',
      action: 'ticket.create',
      resourceType: 'ticket',
      resourceId: 'ticket-456',
      requestPath: '/v1/tickets',
      requestMethod: 'POST',
      requestBody: { title: 'Test ticket' },
      responseStatus: 201,
      ipAddress: '127.0.0.1',
      userAgent: 'test-agent',
      durationMs: 50,
      errorMessage: null,
    }

    logMutation(entry)

    await vi.runAllTimersAsync()

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_log'),
      [
        'agent-123',
        'ticket.create',
        'ticket',
        'ticket-456',
        '/v1/tickets',
        'POST',
        JSON.stringify({ title: 'Test ticket' }),
        201,
        '127.0.0.1',
        'test-agent',
        50,
        null,
      ]
    )
  })

  it('logs mutation with minimal fields', async () => {
    const entry: AuditLogEntry = {
      agentId: 'anonymous',
      action: 'ticket.list',
      resourceType: 'ticket',
      requestPath: '/v1/tickets',
      requestMethod: 'POST',
    }

    logMutation(entry)

    await vi.runAllTimersAsync()

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_log'),
      [
        'anonymous',
        'ticket.list',
        'ticket',
        null,
        '/v1/tickets',
        'POST',
        null,
        null,
        null,
        null,
        null,
        null,
      ]
    )
  })

  it('logs error message when provided', async () => {
    const entry: AuditLogEntry = {
      agentId: 'agent-123',
      action: 'ticket.create',
      resourceType: 'ticket',
      requestPath: '/v1/tickets',
      requestMethod: 'POST',
      responseStatus: 400,
      errorMessage: 'Invalid input',
    }

    logMutation(entry)

    await vi.runAllTimersAsync()

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO audit_log'),
      expect.arrayContaining(['Invalid input'])
    )
  })

  it('handles database errors gracefully', async () => {
    mockQuery.mockRejectedValueOnce(new Error('DB connection failed'))

    const entry: AuditLogEntry = {
      agentId: 'agent-123',
      action: 'ticket.create',
      resourceType: 'ticket',
      requestPath: '/v1/tickets',
      requestMethod: 'POST',
    }

    logMutation(entry)

    await vi.runAllTimersAsync()

    expect(mockQuery).toHaveBeenCalled()
  })
})
