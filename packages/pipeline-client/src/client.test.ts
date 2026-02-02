import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PipelineClient } from './client.js';
import { PipelineAPIError } from './errors.js';
import type { Ticket } from '@pipeline/shared';

const mockTicket: Ticket = {
  id: 'test-id-123',
  notion_page_id: 'notion-123',
  state: 'INTAKE',
  previous_state: null,
  state_changed_at: new Date(),
  title: 'Test Ticket',
  source: 'notion',
  github_pr_url: null,
  github_pr_number: null,
  github_repo: null,
  notion_status: null,
  notion_synced_at: null,
  notion_sync_error: null,
  agent_vm_id: null,
  created_at: new Date(),
  updated_at: new Date(),
  completed_at: null,
  metadata: {},
};

describe('PipelineClient', () => {
  let client: PipelineClient;
  let originalFetch: typeof global.fetch;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originalFetch = global.fetch;
    mockFetch = vi.fn();
    global.fetch = mockFetch;

    process.env.PIPELINE_API_KEY = 'test-api-key';

    client = new PipelineClient({
      apiUrl: 'https://api.example.com',
      agentId: 'test-agent',
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.PIPELINE_API_KEY;
    vi.restoreAllMocks();
  });

  describe('request formatting', () => {
    it('includes Authorization header with Bearer token', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.getTicket('test-id');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/test-id',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer test-api-key',
          }),
        })
      );
    });

    it('includes X-Agent-ID header', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.getTicket('test-id');

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Agent-ID': 'test-agent',
          }),
        })
      );
    });

    it('includes Content-Type header for JSON', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.createTicket({
        notion_page_id: 'test-page',
        title: 'Test',
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
          }),
        })
      );
    });

    it('sends correct HTTP method for POST requests', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.createTicket({
        notion_page_id: 'test-page',
        title: 'Test',
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'POST',
        })
      );
    });

    it('sends correct HTTP method for GET requests', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.getTicket('test-id');

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          method: 'GET',
        })
      );
    });

    it('serializes body as JSON for POST requests', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      const requestData = {
        notion_page_id: 'test-page',
        title: 'Test Title',
        source: 'notion' as const,
      };

      await client.createTicket(requestData);

      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          body: JSON.stringify(requestData),
        })
      );
    });
  });

  describe('error handling', () => {
    it('throws PipelineAPIError on non-ok response', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: () => Promise.resolve({ message: 'Invalid request' }),
      });

      await expect(client.getTicket('test-id')).rejects.toThrow(PipelineAPIError);
    });

    it('includes status code in PipelineAPIError', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: () => Promise.resolve({ message: 'Ticket not found' }),
      });

      try {
        await client.getTicket('test-id');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(PipelineAPIError);
        expect((e as PipelineAPIError).status).toBe(404);
      }
    });

    it('includes error message from response body', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: () => Promise.resolve({ message: 'Database connection failed' }),
      });

      try {
        await client.getTicket('test-id');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(PipelineAPIError);
        expect((e as PipelineAPIError).message).toBe('Database connection failed');
      }
    });

    it('falls back to statusText when JSON parsing fails', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: () => Promise.reject(new Error('Not JSON')),
      });

      try {
        await client.getTicket('test-id');
        expect.fail('Should have thrown');
      } catch (e) {
        expect(e).toBeInstanceOf(PipelineAPIError);
        expect((e as PipelineAPIError).message).toBe('Bad Gateway');
      }
    });
  });

  describe('createTicket', () => {
    it('calls POST /v1/tickets with correct payload', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      const input = {
        notion_page_id: 'notion-page-123',
        title: 'New Ticket',
        source: 'github' as const,
        metadata: { priority: 'high' },
      };

      await client.createTicket(input);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(input),
        })
      );
    });

    it('returns the created ticket', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      const result = await client.createTicket({
        notion_page_id: 'notion-123',
        title: 'Test',
      });

      expect(result).toEqual(mockTicket);
    });
  });

  describe('getTicket', () => {
    it('calls GET /v1/tickets/:id', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.getTicket('ticket-id-456');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-id-456',
        expect.objectContaining({ method: 'GET' })
      );
    });
  });

  describe('findByNotionId', () => {
    it('calls GET /v1/tickets/by-notion/:id', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTicket),
      });

      await client.findByNotionId('notion-page-xyz');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/by-notion/notion-page-xyz',
        expect.any(Object)
      );
    });

    it('returns null on 404', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: () => Promise.resolve({ message: 'Not found' }),
      });

      const result = await client.findByNotionId('nonexistent');

      expect(result).toBeNull();
    });

    it('throws on other errors', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Server Error',
        json: () => Promise.resolve({ message: 'Server error' }),
      });

      await expect(client.findByNotionId('test')).rejects.toThrow(PipelineAPIError);
    });
  });

  describe('transitionState', () => {
    it('calls POST /v1/tickets/:id/transition with correct payload', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      });

      await client.transitionState('ticket-123', 'RESEARCH', 'intake_completed');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/transition',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            to_state: 'RESEARCH',
            trigger: 'intake_completed',
          }),
        })
      );
    });
  });

  describe('setPRCreated', () => {
    it('calls POST /v1/tickets/:id/pr with PR URL', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      });

      await client.setPRCreated('ticket-123', 'https://github.com/owner/repo/pull/42');

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/tickets/ticket-123/pr',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ pr_url: 'https://github.com/owner/repo/pull/42' }),
        })
      );
    });
  });

  describe('queueSync', () => {
    it('calls POST /v1/sync/queue with correct payload', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      });

      await client.queueSync('ticket-123', 'update_status', { status: 'In Progress' });

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.example.com/v1/sync/queue',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            ticket_id: 'ticket-123',
            action: 'update_status',
            payload: { status: 'In Progress' },
          }),
        })
      );
    });
  });

  describe('GCP metadata token fallback', () => {
    it('fetches token from metadata server when PIPELINE_API_KEY is not set', async () => {
      delete process.env.PIPELINE_API_KEY;

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          text: () => Promise.resolve('gcp-identity-token'),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve(mockTicket),
        });

      await client.getTicket('test-id');

      expect(mockFetch).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('metadata.google.internal'),
        expect.objectContaining({
          headers: { 'Metadata-Flavor': 'Google' },
        })
      );

      expect(mockFetch).toHaveBeenNthCalledWith(
        2,
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer gcp-identity-token',
          }),
        })
      );
    });
  });
});

describe('PipelineAPIError', () => {
  it('has correct name property', () => {
    const error = new PipelineAPIError(400, 'Bad request');
    expect(error.name).toBe('PipelineAPIError');
  });

  it('stores status and message', () => {
    const error = new PipelineAPIError(503, 'Service unavailable');
    expect(error.status).toBe(503);
    expect(error.message).toBe('Service unavailable');
  });

  it('is an instance of Error', () => {
    const error = new PipelineAPIError(500, 'Test');
    expect(error).toBeInstanceOf(Error);
  });
});
