import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Hono } from 'hono'

vi.mock('../services/audit.service.js', () => ({
  logMutation: vi.fn(),
}))

import { auditMiddleware } from './audit.js'
import { logMutation } from '../services/audit.service.js'

const mockLogMutation = vi.mocked(logMutation)

describe('audit middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('logs POST requests with correct action and resource', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.post(
      '/tickets',
      auditMiddleware({
        action: 'ticket.create',
        resourceType: 'ticket',
      }),
      (c) => c.json({ id: '123' }, 201)
    )

    await app.request('/tickets', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'test-agent',
        action: 'ticket.create',
        resourceType: 'ticket',
        requestMethod: 'POST',
        requestPath: '/tickets',
        responseStatus: 201,
      })
    )
  })

  it('does not log GET requests', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.get(
      '/tickets',
      auditMiddleware({
        action: 'ticket.list',
        resourceType: 'ticket',
      }),
      (c) => c.json([])
    )

    await app.request('/tickets', { method: 'GET' })

    expect(mockLogMutation).not.toHaveBeenCalled()
  })

  it('extracts resource ID from params', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.post(
      '/tickets/:id/transition',
      auditMiddleware({
        action: 'ticket.transition',
        resourceType: 'ticket',
        getResourceId: (c) => c.req.param('id'),
      }),
      (c) => c.json({ id: c.req.param('id') })
    )

    await app.request('/tickets/abc-123/transition', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceId: 'abc-123',
        action: 'ticket.transition',
      })
    )
  })

  it('logs error message on failed requests', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.post(
      '/tickets',
      auditMiddleware({
        action: 'ticket.create',
        resourceType: 'ticket',
      }),
      (c) => c.json({ error: 'Invalid input' }, 400)
    )

    await app.request('/tickets', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        responseStatus: 400,
        errorMessage: 'Invalid input',
      })
    )
  })

  it('uses anonymous when agentId is null', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: null })
      await next()
    })

    app.post(
      '/tickets',
      auditMiddleware({
        action: 'ticket.create',
        resourceType: 'ticket',
      }),
      (c) => c.json({ id: '123' }, 201)
    )

    await app.request('/tickets', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'anonymous',
      })
    )
  })

  it('logs DELETE requests', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.delete(
      '/tickets/:id',
      auditMiddleware({
        action: 'ticket.delete',
        resourceType: 'ticket',
        getResourceId: (c) => c.req.param('id'),
      }),
      (c) => c.json({ deleted: true })
    )

    await app.request('/tickets/123', { method: 'DELETE' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        requestMethod: 'DELETE',
        action: 'ticket.delete',
        resourceId: '123',
      })
    )
  })

  it('captures request body when getRequestBody is provided', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.post(
      '/tickets',
      auditMiddleware({
        action: 'ticket.create',
        resourceType: 'ticket',
        getRequestBody: () => ({ title: 'Test' }),
      }),
      (c) => c.json({ id: '123' }, 201)
    )

    await app.request('/tickets', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: { title: 'Test' },
      })
    )
  })

  it('captures duration', async () => {
    const app = new Hono()

    app.use('*', async (c, next) => {
      c.set('auth', { agentId: 'test-agent' })
      await next()
    })

    app.post(
      '/tickets',
      auditMiddleware({
        action: 'ticket.create',
        resourceType: 'ticket',
      }),
      (c) => c.json({ id: '123' }, 201)
    )

    await app.request('/tickets', { method: 'POST' })

    expect(mockLogMutation).toHaveBeenCalledWith(
      expect.objectContaining({
        durationMs: expect.any(Number),
      })
    )
  })
})
