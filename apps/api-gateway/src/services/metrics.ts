const startTime = Date.now()

interface MetricsBucket {
  count: number
  sum: number
  buckets: Map<number, number>
}

interface RouteMetrics {
  requests: number
  statusCodes: Map<number, number>
  latency: MetricsBucket
}

const LATENCY_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]

const routeMetrics = new Map<string, RouteMetrics>()
let totalRequests = 0
let totalErrors = 0

function getOrCreateRouteMetrics(route: string): RouteMetrics {
  let metrics = routeMetrics.get(route)
  if (!metrics) {
    metrics = {
      requests: 0,
      statusCodes: new Map(),
      latency: {
        count: 0,
        sum: 0,
        buckets: new Map(LATENCY_BUCKETS.map((b) => [b, 0])),
      },
    }
    routeMetrics.set(route, metrics)
  }
  return metrics
}

export function recordRequest(route: string, statusCode: number, latencyMs: number): void {
  totalRequests++
  if (statusCode >= 400) {
    totalErrors++
  }

  const metrics = getOrCreateRouteMetrics(route)
  metrics.requests++
  metrics.statusCodes.set(statusCode, (metrics.statusCodes.get(statusCode) || 0) + 1)

  metrics.latency.count++
  metrics.latency.sum += latencyMs

  for (const bucket of LATENCY_BUCKETS) {
    if (latencyMs <= bucket) {
      metrics.latency.buckets.set(bucket, (metrics.latency.buckets.get(bucket) || 0) + 1)
    }
  }
}

export function getUptimeSeconds(): number {
  return Math.floor((Date.now() - startTime) / 1000)
}

export function getVersion(): string {
  return process.env.K_REVISION || process.env.npm_package_version || 'unknown'
}

export function getMetricsPrometheus(): string {
  const lines: string[] = []

  lines.push('# HELP api_gateway_uptime_seconds Time since process start')
  lines.push('# TYPE api_gateway_uptime_seconds gauge')
  lines.push(`api_gateway_uptime_seconds ${getUptimeSeconds()}`)
  lines.push('')

  lines.push('# HELP api_gateway_requests_total Total number of HTTP requests')
  lines.push('# TYPE api_gateway_requests_total counter')
  lines.push(`api_gateway_requests_total ${totalRequests}`)
  lines.push('')

  lines.push('# HELP api_gateway_errors_total Total number of HTTP errors (4xx and 5xx)')
  lines.push('# TYPE api_gateway_errors_total counter')
  lines.push(`api_gateway_errors_total ${totalErrors}`)
  lines.push('')

  lines.push('# HELP api_gateway_requests_by_route_total Requests by route')
  lines.push('# TYPE api_gateway_requests_by_route_total counter')
  for (const [route, metrics] of routeMetrics) {
    lines.push(`api_gateway_requests_by_route_total{route="${route}"} ${metrics.requests}`)
  }
  lines.push('')

  lines.push('# HELP api_gateway_requests_by_status_total Requests by status code')
  lines.push('# TYPE api_gateway_requests_by_status_total counter')
  for (const [route, metrics] of routeMetrics) {
    for (const [status, count] of metrics.statusCodes) {
      lines.push(
        `api_gateway_requests_by_status_total{route="${route}",status="${status}"} ${count}`
      )
    }
  }
  lines.push('')

  lines.push('# HELP api_gateway_request_duration_seconds Request latency histogram')
  lines.push('# TYPE api_gateway_request_duration_seconds histogram')
  for (const [route, metrics] of routeMetrics) {
    for (const [bucket, count] of metrics.latency.buckets) {
      const bucketSec = bucket / 1000
      lines.push(
        `api_gateway_request_duration_seconds_bucket{route="${route}",le="${bucketSec}"} ${count}`
      )
    }
    lines.push(
      `api_gateway_request_duration_seconds_bucket{route="${route}",le="+Inf"} ${metrics.latency.count}`
    )
    lines.push(
      `api_gateway_request_duration_seconds_sum{route="${route}"} ${metrics.latency.sum / 1000}`
    )
    lines.push(
      `api_gateway_request_duration_seconds_count{route="${route}"} ${metrics.latency.count}`
    )
  }

  return lines.join('\n')
}

export interface MetricsJSON {
  uptime_seconds: number
  version: string
  total_requests: number
  total_errors: number
  error_rate: number
  routes: Record<
    string,
    {
      requests: number
      status_codes: Record<string, number>
      latency_ms: {
        count: number
        sum: number
        avg: number
      }
    }
  >
}

export function getMetricsJSON(): MetricsJSON {
  const routes: MetricsJSON['routes'] = {}

  for (const [route, metrics] of routeMetrics) {
    const statusCodes: Record<string, number> = {}
    for (const [status, count] of metrics.statusCodes) {
      statusCodes[status.toString()] = count
    }

    routes[route] = {
      requests: metrics.requests,
      status_codes: statusCodes,
      latency_ms: {
        count: metrics.latency.count,
        sum: metrics.latency.sum,
        avg: metrics.latency.count > 0 ? metrics.latency.sum / metrics.latency.count : 0,
      },
    }
  }

  return {
    uptime_seconds: getUptimeSeconds(),
    version: getVersion(),
    total_requests: totalRequests,
    total_errors: totalErrors,
    error_rate: totalRequests > 0 ? totalErrors / totalRequests : 0,
    routes,
  }
}

export function resetMetrics(): void {
  routeMetrics.clear()
  totalRequests = 0
  totalErrors = 0
}
