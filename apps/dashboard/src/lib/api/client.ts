import type { Ticket, TicketListResponse, TicketState, HealthResponse } from './types'

const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app/public'

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE_URL}${path}`

  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })

  if (!response.ok) {
    throw new ApiError(response.status, `API error: ${response.statusText}`)
  }

  return response.json()
}

export interface ListTicketsParams {
  state?: TicketState
  limit?: number
  offset?: number
}

export async function listTickets(params: ListTicketsParams = {}): Promise<TicketListResponse> {
  const searchParams = new URLSearchParams()

  if (params.state) searchParams.set('state', params.state)
  if (params.limit) searchParams.set('limit', String(params.limit))
  if (params.offset) searchParams.set('offset', String(params.offset))

  const query = searchParams.toString()
  const path = `/tickets${query ? `?${query}` : ''}`

  return request<TicketListResponse>(path)
}

export async function getTicket(id: string): Promise<Ticket> {
  return request<Ticket>(`/tickets/${id}`)
}

export async function checkHealth(): Promise<HealthResponse> {
  // Health endpoint is at root, not under /public
  const baseUrl = API_BASE_URL.replace(/\/public$/, '')
  const response = await fetch(`${baseUrl}/health`, {
    headers: { 'Content-Type': 'application/json' },
  })

  if (!response.ok) {
    throw new ApiError(response.status, `API error: ${response.statusText}`)
  }

  const data = await response.json()
  // API returns { status: 'ok' }, normalize to dashboard expected format
  return {
    status: data.status === 'ok' ? 'healthy' : 'unhealthy',
    timestamp: data.timestamp,
  }
}

export { ApiError }
