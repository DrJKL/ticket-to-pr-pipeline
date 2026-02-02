import type { Ticket } from '@pipeline/shared';
import { PipelineAPIError } from './errors.js';

export interface PipelineClientConfig {
  apiUrl: string;
  agentId: string;
}

export interface CreateTicketRequest {
  notion_page_id: string;
  title: string;
  source?: 'notion' | 'github';
  metadata?: Record<string, unknown>;
}

export class PipelineClient {
  private baseUrl: string;
  private agentId: string;

  constructor(config: PipelineClientConfig) {
    this.baseUrl = config.apiUrl;
    this.agentId = config.agentId;
  }

  private async getToken(): Promise<string> {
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

  async transitionState(id: string, toState: string, trigger: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/transition`, {
      to_state: toState,
      trigger,
    });
  }

  async setPRCreated(id: string, prUrl: string): Promise<void> {
    await this.request('POST', `/v1/tickets/${id}/pr`, { pr_url: prUrl });
  }

  async queueSync(
    id: string,
    action: string,
    payload: Record<string, unknown>
  ): Promise<void> {
    await this.request('POST', '/v1/sync/queue', {
      ticket_id: id,
      action,
      payload,
    });
  }
}
