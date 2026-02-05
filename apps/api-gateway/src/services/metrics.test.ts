import { describe, it, expect, beforeEach } from 'vitest'
import {
  recordRequest,
  getMetricsJSON,
  getMetricsPrometheus,
  getUptimeSeconds,
  getVersion,
  resetMetrics,
} from './metrics.js'

describe('metrics service', () => {
  beforeEach(() => {
    resetMetrics()
  })

  describe('recordRequest', () => {
    it('tracks total requests', () => {
      recordRequest('GET /health', 200, 10)
      recordRequest('POST /v1/tickets', 201, 50)

      const metrics = getMetricsJSON()
      expect(metrics.total_requests).toBe(2)
    })

    it('tracks errors for 4xx and 5xx status codes', () => {
      recordRequest('GET /not-found', 404, 5)
      recordRequest('POST /v1/tickets', 500, 100)
      recordRequest('GET /health', 200, 10)

      const metrics = getMetricsJSON()
      expect(metrics.total_errors).toBe(2)
      expect(metrics.error_rate).toBeCloseTo(2 / 3)
    })

    it('tracks requests by route', () => {
      recordRequest('GET /health', 200, 10)
      recordRequest('GET /health', 200, 15)
      recordRequest('POST /v1/tickets', 201, 50)

      const metrics = getMetricsJSON()
      expect(metrics.routes['GET /health'].requests).toBe(2)
      expect(metrics.routes['POST /v1/tickets'].requests).toBe(1)
    })

    it('tracks status codes by route', () => {
      recordRequest('GET /v1/tickets/:id', 200, 10)
      recordRequest('GET /v1/tickets/:id', 404, 5)
      recordRequest('GET /v1/tickets/:id', 200, 15)

      const metrics = getMetricsJSON()
      expect(metrics.routes['GET /v1/tickets/:id'].status_codes['200']).toBe(2)
      expect(metrics.routes['GET /v1/tickets/:id'].status_codes['404']).toBe(1)
    })

    it('tracks latency averages', () => {
      recordRequest('GET /health', 200, 10)
      recordRequest('GET /health', 200, 20)
      recordRequest('GET /health', 200, 30)

      const metrics = getMetricsJSON()
      expect(metrics.routes['GET /health'].latency_ms.count).toBe(3)
      expect(metrics.routes['GET /health'].latency_ms.sum).toBe(60)
      expect(metrics.routes['GET /health'].latency_ms.avg).toBe(20)
    })
  })

  describe('getMetricsPrometheus', () => {
    it('returns Prometheus format with all metrics', () => {
      recordRequest('GET /health', 200, 10)
      recordRequest('POST /v1/tickets', 201, 100)

      const output = getMetricsPrometheus()

      expect(output).toContain('# TYPE api_gateway_requests_total counter')
      expect(output).toContain('api_gateway_requests_total 2')
      expect(output).toContain('api_gateway_requests_by_route_total{route="GET /health"} 1')
      expect(output).toContain('api_gateway_requests_by_route_total{route="POST /v1/tickets"} 1')
      expect(output).toContain('# TYPE api_gateway_request_duration_seconds histogram')
    })

    it('includes uptime gauge', () => {
      const output = getMetricsPrometheus()
      expect(output).toContain('# TYPE api_gateway_uptime_seconds gauge')
      expect(output).toMatch(/api_gateway_uptime_seconds \d+/)
    })
  })

  describe('getUptimeSeconds', () => {
    it('returns non-negative uptime', () => {
      const uptime = getUptimeSeconds()
      expect(uptime).toBeGreaterThanOrEqual(0)
    })
  })

  describe('getVersion', () => {
    it('returns version string', () => {
      const version = getVersion()
      expect(typeof version).toBe('string')
      expect(version.length).toBeGreaterThan(0)
    })
  })

  describe('resetMetrics', () => {
    it('clears all metrics', () => {
      recordRequest('GET /health', 200, 10)
      recordRequest('POST /v1/tickets', 500, 100)

      resetMetrics()

      const metrics = getMetricsJSON()
      expect(metrics.total_requests).toBe(0)
      expect(metrics.total_errors).toBe(0)
      expect(Object.keys(metrics.routes)).toHaveLength(0)
    })
  })
})
