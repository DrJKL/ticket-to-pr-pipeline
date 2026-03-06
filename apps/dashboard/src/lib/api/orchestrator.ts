import type { WorkflowType } from './types'

const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'https://api-gateway-856475788601.us-central1.run.app/public'

// Orchestrator endpoints go through api-gateway at /public/orchestrator/*
// In dev, can also point directly to orchestrator
const ORCHESTRATOR_URL =
  import.meta.env.VITE_ORCHESTRATOR_URL ||
  `${API_BASE_URL.replace(/\/public$/, '')}/v1/orchestrator`

class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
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

export interface PauseState {
  all: boolean
  reviews: boolean
  tickets: boolean
}

export interface OrchestratorStatus {
  mode: 'shadow' | 'live'
  running: boolean
  paused: PauseState
  uptime: number
  timestamp: string
}

export interface CostSummary {
  gcp: { daily: number; weekly: number; monthly: number }
  amp: { daily: number; weekly: number; monthly: number; balance: number }
  dispatch: { daily: number; weekly: number; monthly: number }
  total: { daily: number; weekly: number; monthly: number }
}

export interface CostTrend {
  date: string
  gcp: number
  amp: number
  dispatch: number
  total: number
}

export interface CostsResponse {
  summary: CostSummary
  trends: CostTrend[]
}

export interface CostAlert {
  id: string
  type: 'spike' | 'threshold' | 'balance_low'
  severity: 'warning' | 'critical'
  message: string
  source: 'gcp' | 'amp' | 'dispatch' | 'total'
  currentValue: number
  threshold: number
  createdAt: string
  acknowledged: boolean
}

export async function getOrchestratorStatus(): Promise<OrchestratorStatus> {
  return request<OrchestratorStatus>(`${ORCHESTRATOR_URL}/status`)
}

export async function pauseWorkflow(
  workflow: WorkflowType = 'all',
  reason?: string
): Promise<{ success: boolean; paused: PauseState }> {
  return request(`${ORCHESTRATOR_URL}/pause`, {
    method: 'POST',
    body: JSON.stringify({ workflow, actor: 'dashboard', reason }),
  })
}

export async function resumeWorkflow(
  workflow: WorkflowType = 'all',
  reason?: string
): Promise<{ success: boolean; paused: PauseState }> {
  return request(`${ORCHESTRATOR_URL}/resume`, {
    method: 'POST',
    body: JSON.stringify({ workflow, actor: 'dashboard', reason }),
  })
}

export async function getCosts(days: number = 30): Promise<CostsResponse> {
  return request<CostsResponse>(`${ORCHESTRATOR_URL}/costs?days=${days}`)
}

export async function getAlerts(): Promise<{ alerts: CostAlert[] }> {
  return request<{ alerts: CostAlert[] }>(`${ORCHESTRATOR_URL}/alerts`)
}

export async function acknowledgeAlert(alertId: string): Promise<{ success: boolean }> {
  return request(`${ORCHESTRATOR_URL}/alerts/${alertId}/acknowledge`, { method: 'POST' })
}

export { ApiError }
