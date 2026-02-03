import type { Ticket, TicketState } from '@pipeline/shared';
import { PipelineAPIError } from './errors.js';

export interface PipelineClientConfig {
  apiUrl?: string;
  apiKey?: string;
  agentId: string;
}

export interface CreateTicketRequest {
  notion_page_id?: string;
  github_issue_url?: string;
  title?: string;
  source?: 'notion' | 'github';
  metadata?: Record<string, unknown>;
}

export interface ListTicketsRequest {
  state?: TicketState;
  agent_id?: string;
  limit?: number;
  offset?: number;
}

export interface ListTicketsResponse {
  tickets: Ticket[];
  total: number;
  limit: number;
  offset: number;
}

export class PipelineClient {
  private baseUrl: string;
  private agentId: string;
  private apiKey?: string;

  constructor(config: PipelineClientConfig) {
    this.baseUrl = config.apiUrl ?? process.env.PIPELINE_API_URL ?? 'http://localhost:3000';
    this.agentId = config.agentId;
    this.apiKey = config.apiKey;
  }

  private async getToken(): Promise<string> {
    if (this.apiKey) {
      return this.apiKey;
    }

    if (process.env.PIPELINE_API_KEY) {
      return process.env.PIPELINE_API_KEY;
    }

    const res = await fetch(
      `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${this.baseUrl}`,
      { headers: { 'Metadata-Flavor': 'Google' } }
    );
    return res.text();
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.getToken();

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'X-Agent-ID': this.agentId,
      },
      body: body ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const error = (await res.json().catch(() => ({ message: res.statusText }))) as {
        message: string;
      };
      throw new PipelineAPIError(res.status, error.message);
    }

    return res.json() as Promise<T>;
  }

  async createTicket(data: CreateTicketRequest): Promise<Ticket> {
    return this.request('POST', '/v1/tickets', data);
  }

  async getTicket(id: string): Promise<Ticket> {
    return this.request('GET', `/v1/tickets/${id}`);
  }

  async findByNotionId(notionPageId: string): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-notion/${notionPageId}`);
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 404) return null;
      throw e;
    }
  }

  async findByGitHubIssue(repo: string, issueId: number): Promise<Ticket | null> {
    try {
      return await this.request('GET', `/v1/tickets/by-github/${repo}/${issueId}`);
    } catch (e) {
      if (e instanceof PipelineAPIError && e.status === 404) return null;
      throw e;
    }
  }

  async listTickets(params: ListTicketsRequest = {}): Promise<ListTicketsResponse> {
    const searchParams = new URLSearchParams();
    if (params.state) searchParams.set('state', params.state);
    if (params.agent_id) searchParams.set('agent_id', params.agent_id);
    if (params.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params.offset !== undefined) searchParams.set('offset', String(params.offset));

    const queryString = searchParams.toString();
    const path = queryString ? `/v1/tickets?${queryString}` : '/v1/tickets';
    return this.request('GET', path);
  }

  async transitionState(id: string, toState: TicketState, reason?: string): Promise<Ticket> {
    return this.request('POST', `/v1/tickets/${id}/transition`, {
      to_state: toState,
      reason,
    });
  }

  async updateTicketState(id: string, toState: TicketState, reason?: string): Promise<Ticket> {
    return this.transitionState(id, toState, reason);
  }

  async setPRCreated(id: string, prUrl: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/pr`, { pr_url: prUrl });
  }

  async queueSync(
    id: string,
    action: 'update_status' | 'update_pr_url' | 'mark_done',
    payload: { status?: string; prUrl?: string } = {},
    priority: 'high' | 'normal' | 'low' = 'normal'
  ): Promise<{ queued: boolean; message_id: string; ticket_id: string; action: string; priority: string }> {
    return this.request('POST', '/v1/sync/queue', {
      ticket_id: id,
      action,
      payload,
      priority,
    });
  }
}
