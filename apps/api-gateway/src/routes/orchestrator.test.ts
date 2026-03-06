import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Hono } from 'hono'

const originalFetch = globalThis.fetch

describe('Orchestrator proxy route', () => {
  let app: Hono

  beforeEach(async () => {
    vi.stubEnv('ORCHESTRATOR_INTERNAL_URL', 'http://test-orchestrator:8080')

    vi.resetModules()
    const mod = await import('./orchestrator.js')
    app = new Hono()
    app.route('/orchestrator', mod.orchestrator)
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.unstubAllEnvs()
  })

  it('proxies GET /orchestrator/status to upstream /api/status', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ mode: 'shadow', running: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    const res = await app.request('/orchestrator/status')
    expect(res.status).toBe(200)

    const body = (await res.json()) as { mode: string; running: boolean }
    expect(body.mode).toBe('shadow')
    expect(body.running).toBe(true)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://test-orchestrator:8080/api/status',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('proxies POST /orchestrator/pause with request body', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    const res = await app.request('/orchestrator/pause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workflow: 'all', actor: 'dashboard' }),
    })

    expect(res.status).toBe(200)
    const body = (await res.json()) as { success: boolean }
    expect(body.success).toBe(true)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://test-orchestrator:8080/api/pause',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('proxies GET /orchestrator/costs with query params', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ summary: {}, trends: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    const res = await app.request('/orchestrator/costs?days=7')
    expect(res.status).toBe(200)

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://test-orchestrator:8080/api/costs',
      expect.objectContaining({ method: 'GET' })
    )
  })

  it('proxies POST /orchestrator/alerts/abc123/acknowledge', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    const res = await app.request('/orchestrator/alerts/abc123/acknowledge', {
      method: 'POST',
    })

    expect(res.status).toBe(200)
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://test-orchestrator:8080/api/alerts/abc123/acknowledge',
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('passes through upstream error status codes', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      })
    )

    const res = await app.request('/orchestrator/alerts/unknown/acknowledge', {
      method: 'POST',
    })

    expect(res.status).toBe(404)
  })

  it('returns 502 when upstream is unreachable', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'))

    const res = await app.request('/orchestrator/status')
    expect(res.status).toBe(502)

    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('Orchestrator unavailable')
  })

  it('strips host header before proxying', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    await app.request('/orchestrator/status', {
      headers: { Host: 'evil.example.com' },
    })

    const calledHeaders = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].headers
    expect(calledHeaders.get('host')).toBeNull()
  })

  it('defaults content-type to application/json when upstream omits it', async () => {
    const mockResponse = new Response('{"ok":true}', { status: 200 })
    // Remove the default content-type so our fallback triggers
    Object.defineProperty(mockResponse.headers, 'get', {
      value: () => null,
    })
    globalThis.fetch = vi.fn().mockResolvedValue(mockResponse)

    const res = await app.request('/orchestrator/status')
    expect(res.headers.get('content-type')).toContain('application/json')
  })

  it('does not send body for GET requests', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    await app.request('/orchestrator/status')

    const call = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1]
    expect(call.body).toBeUndefined()
  })

  it('uses default ORCHESTRATOR_INTERNAL_URL when env var is not set', async () => {
    vi.stubEnv('ORCHESTRATOR_INTERNAL_URL', '')

    vi.resetModules()
    const mod = await import('./orchestrator.js')
    const freshApp = new Hono()
    freshApp.route('/orchestrator', mod.orchestrator)

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    )

    await freshApp.request('/orchestrator/status')

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://orchestrator:8080/api/status',
      expect.anything()
    )
  })
})
