import type { Ticket, TicketState, AgentContext } from '@pipeline/shared'
import { PipelineAPIError } from './errors.js'
import { captureAgentContext } from './context.js'

export interface PipelineClientConfig {
  apiUrl?: string
  apiKey?: string
  agentId: string
  /** If true, don't auto-capture context on requests. Default: false */
  disableContextCapture?: boolean
}

export interface CreateTicketRequest {
  notion_page_id?: string
  github_issue_url?: string
  title?: string
  source?: 'notion' | 'github'
  metadata?: Record<string, unknown>
}

export interface ListTicketsRequest {
  state?: TicketState
  agent_id?: string
  limit?: number
  offset?: number
}

export interface ListTicketsResponse {
  tickets: Ticket[]
  total: number
  limit: number
  offset: number
}

export interface ClaimTicketRequest {
  preferredStates?: TicketState[]
  leaseDuration?: string
}

export interface ClaimTicketResponse {
  ticket: Ticket | null
  lease_expires_at: string | null
}

export interface HeartbeatResponse {
  renewed: boolean
  expires_at: string | null
}

export interface ReleaseResponse {
  released: boolean
}

export interface LockInfoResponse {
  locked_by: string | null
  locked_at: string | null
  lock_expires_at: string | null
  is_locked: boolean
}

export class PipelineClient {
  private baseUrl: string
  private agentId: string
  private apiKey?: string
  private heartbeatIntervals: Map<string, NodeJS.Timeout> = new Map()
  private disableContextCapture: boolean

  constructor(config: PipelineClientConfig) {
    this.baseUrl =
      config.apiUrl ??
      process.env.PIPELINE_API_URL ??
      'https://api-gateway-856475788601.us-central1.run.app'
    this.agentId = config.agentId
    this.apiKey = config.apiKey
    this.disableContextCapture = config.disableContextCapture ?? false
  }

  /**
   * Captures the current agent context (hostname, VM_ID, cwd, repo_path).
   * Returns null if context capture is disabled.
   */
  private getContext(): AgentContext | null {
    if (this.disableContextCapture) {
      return null
    }
    return captureAgentContext()
  }

  private async getToken(): Promise<string> {
    if (this.apiKey) {
      return this.apiKey
    }

    if (process.env.PIPELINE_API_KEY) {
      return process.env.PIPELINE_API_KEY
    }

    try {
      const { execSync } = await import('node:child_process')
      const key = execSync(
        'gcloud secrets versions access latest --secret=pipeline-api-key-dev --project=ticket-pipeline-486202',
        { timeout: 10_000, stdio: ['pipe', 'pipe', 'pipe'] }
      )
        .toString()
        .trim()
      if (key) return key
    } catch {
      // gcloud not available or not authenticated, fall through to metadata server
    }

    const res = await fetch(
      `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${this.baseUrl}`,
      { headers: { 'Metadata-Flavor': 'Google' } }
    )
    return res.text()
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.getToken()

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Agent-ID': this.agentId,
      },
      body: body ? JSON.stringify(body) : undefined,
    })

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ message: res.statusText }))) as {
        message: string
      }
      throw new PipelineAPIError(res.status, error.message)
    }

    return res.json() as Promise<T>
  }

  async createTicket(data: CreateTicketRequest): Promise<Ticket> {
    const context = this.getContext()
    return this.request('POST', '/v1/tickets', {
      ...data,
      context,
    })
  }

  async getTicket(id: string): Promise<Ticket> {
    return this.request('GET', `/v1/tickets/${id}`)
  }

  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-notion/${notionPageId}`)
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 404) return null
      throw e
    }
  }

  async findByGitHubIssue(repo: string, issueId: number): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-github/${repo}/${issueId}`)
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 404) return null
      throw e
    }
  }

  async listTickets(params: ListTicketsRequest = {}): Promise<ListTicketsResponse> {
    const searchParams = new URLSearchParams()
    if (params.state) searchParams.set('state', params.state)
    if (params.agent_id) searchParams.set('agent_id', params.agent_id)
    if (params.limit !== undefined) searchParams.set('limit', String(params.limit))
    if (params.offset !== undefined) searchParams.set('offset', String(params.offset))

    const queryString = searchParams.toString()
    const path = queryString ? `/v1/tickets?${queryString}` : '/v1/tickets'
    return this.request('GET', path)
  }

  async transitionState(id: string, toState: TicketState, reason?: string): Promise<Ticket> {
    const context = this.getContext()
    return this.request('POST', `/v1/tickets/${id}/transition`, {
      to_state: toState,
      reason,
      context,
    })
  }

  async updateTicketState(id: string, toState: TicketState, reason?: string): Promise<Ticket> {
    return this.transitionState(id, toState, reason)
  }

  async registerBranch(id: string, branch: string, repo: string): Promise<Ticket> {
    return this.request('POST', `/v1/tickets/${id}/branch`, { branch, repo })
  }

  async setPRCreated(id: string, prUrl: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/pr`, { pr_url: prUrl })
  }

  async queueSync(
    id: string,
    action: 'update_status' | 'update_pr_url' | 'mark_done',
    payload: { status?: string; prUrl?: string } = {},
    priority: 'high' | 'normal' | 'low' = 'normal'
  ): Promise<{
    queued: boolean
    message_id: string
    ticket_id: string
    action: string
    priority: string
  }> {
    return this.request('POST', '/v1/sync/queue', {
      ticket_id: id,
      action,
      payload,
      priority,
    })
  }

  async claimTicket(options: ClaimTicketRequest = {}): Promise<ClaimTicketResponse> {
    try {
      return await this.request<ClaimTicketResponse>('POST', '/v1/tickets/claim', {
        preferred_states: options.preferredStates,
        lease_duration: options.leaseDuration,
      })
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 204) {
        return { ticket: null, lease_expires_at: null }
      }
      throw e
    }
  }

  async heartbeat(ticketId: string, extension?: string): Promise<HeartbeatResponse> {
    return this.request('POST', `/v1/tickets/${ticketId}/heartbeat`, {
      extension,
    })
  }

  async releaseLock(ticketId: string): Promise<ReleaseResponse> {
    this.stopAutoHeartbeat(ticketId)
    return this.request('POST', `/v1/tickets/${ticketId}/release`, {})
  }

  async getLockInfo(ticketId: string): Promise<LockInfoResponse> {
    return this.request('GET', `/v1/tickets/${ticketId}/lock`)
  }

  startAutoHeartbeat(ticketId: string, intervalMs: number = 5 * 60 * 1000): void {
    this.stopAutoHeartbeat(ticketId)

    const interval = setInterval(async () => {
      try {
        await this.heartbeat(ticketId)
      } catch {
        this.stopAutoHeartbeat(ticketId)
      }
    }, intervalMs)

    this.heartbeatIntervals.set(ticketId, interval)
  }

  stopAutoHeartbeat(ticketId: string): void {
    const interval = this.heartbeatIntervals.get(ticketId)
    if (interval) {
      clearInterval(interval)
      this.heartbeatIntervals.delete(ticketId)
    }
  }

  stopAllAutoHeartbeats(): void {
    for (const ticketId of this.heartbeatIntervals.keys()) {
      this.stopAutoHeartbeat(ticketId)
    }
  }
}
