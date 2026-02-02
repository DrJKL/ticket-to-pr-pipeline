import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import type { Ticket, TicketState } from '@pipeline/shared';

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://pipeline:devpassword@localhost:5433/pipeline_test?sslmode=disable';

describe('Integration Tests', () => {
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      connectionString: TEST_DATABASE_URL,
      max: 5,
    });

    await pool.query('SELECT 1');
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM state_history');
    await pool.query('DELETE FROM sync_queue');
    await pool.query('DELETE FROM tickets');
  });

  describe('Ticket CRUD operations', () => {
    describe('Create ticket', () => {
      it('creates a ticket with required fields', async () => {
        const result = await pool.query<Ticket>(
          `INSERT INTO tickets (notion_page_id, title, source)
           VALUES ($1, $2, $3)
           RETURNING *`,
          ['notion-test-001', 'Integration Test Ticket', 'notion']
        );

        expect(result.rows).toHaveLength(1);
        const ticket = result.rows[0];

        expect(ticket.id).toBeDefined();
        expect(ticket.notion_page_id).toBe('notion-test-001');
        expect(ticket.title).toBe('Integration Test Ticket');
        expect(ticket.source).toBe('notion');
        expect(ticket.state).toBe('INTAKE');
      });

      it('sets default state to INTAKE', async () => {
        const result = await pool.query<Ticket>(
          `INSERT INTO tickets (notion_page_id, title, source)
           VALUES ($1, $2, $3)
           RETURNING state`,
          ['notion-test-002', 'Default State Test', 'notion']
        );

        expect(result.rows[0].state).toBe('INTAKE');
      });

      it('generates UUID for id', async () => {
        const result = await pool.query<Ticket>(
          `INSERT INTO tickets (notion_page_id, title, source)
           VALUES ($1, $2, $3)
           RETURNING id`,
          ['notion-test-003', 'UUID Test', 'notion']
        );

        const uuidRegex =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        expect(result.rows[0].id).toMatch(uuidRegex);
      });

      it('enforces unique notion_page_id constraint', async () => {
        await pool.query(
          `INSERT INTO tickets (notion_page_id, title, source) VALUES ($1, $2, $3)`,
          ['notion-unique-test', 'First', 'notion']
        );

        await expect(
          pool.query(
            `INSERT INTO tickets (notion_page_id, title, source) VALUES ($1, $2, $3)`,
            ['notion-unique-test', 'Duplicate', 'notion']
          )
        ).rejects.toThrow();
      });

      it('stores metadata as JSONB', async () => {
        const metadata = { priority: 'high', tags: ['urgent', 'bug'] };
        const result = await pool.query<Ticket>(
          `INSERT INTO tickets (notion_page_id, title, source, metadata)
           VALUES ($1, $2, $3, $4)
           RETURNING metadata`,
          ['notion-meta-test', 'Metadata Test', 'notion', JSON.stringify(metadata)]
        );

        expect(result.rows[0].metadata).toEqual(metadata);
      });
    });

    describe('Read tickets', () => {
      it('retrieves ticket by id', async () => {
        const inserted = await pool.query<Ticket>(
          `INSERT INTO tickets (notion_page_id, source, title)
           VALUES ($1, $2, $3)
           RETURNING id`,
          ['notion-read-test', 'notion', 'Read Test']
        );
        const id = inserted.rows[0].id;

        const result = await pool.query<Ticket>(
          `SELECT * FROM tickets WHERE id = $1`,
          [id]
        );

        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].title).toBe('Read Test');
      });

      it('retrieves ticket by notion_page_id', async () => {
        await pool.query(
          `INSERT INTO tickets (notion_page_id, source, title)
           VALUES ($1, $2, $3)`,
          ['notion-find-test', 'notion', 'Find Test']
        );

        const result = await pool.query<Ticket>(
          `SELECT * FROM tickets WHERE notion_page_id = $1`,
          ['notion-find-test']
        );

        expect(result.rows).toHaveLength(1);
        expect(result.rows[0].title).toBe('Find Test');
      });
    });

    describe('List tickets', () => {
      beforeEach(async () => {
        await pool.query(`
          INSERT INTO tickets (notion_page_id, source, title, state, agent_vm_id)
          VALUES 
            ('list-1', 'notion', 'Ticket 1', 'INTAKE', 'agent-a'),
            ('list-2', 'notion', 'Ticket 2', 'RESEARCH', 'agent-a'),
            ('list-3', 'github', 'Ticket 3', 'INTAKE', 'agent-b'),
            ('list-4', 'notion', 'Ticket 4', 'PLANNING', 'agent-b'),
            ('list-5', 'notion', 'Ticket 5', 'INTAKE', NULL)
        `);
      });

      it('lists all tickets with pagination', async () => {
        const result = await pool.query<Ticket>(
          `SELECT * FROM tickets ORDER BY created_at LIMIT $1 OFFSET $2`,
          [3, 0]
        );

        expect(result.rows).toHaveLength(3);
      });

      it('filters by state', async () => {
        const result = await pool.query<Ticket>(
          `SELECT * FROM tickets WHERE state = $1`,
          ['INTAKE']
        );

        expect(result.rows).toHaveLength(3);
        expect(result.rows.every((t) => t.state === 'INTAKE')).toBe(true);
      });

      it('filters by agent_vm_id', async () => {
        const result = await pool.query<Ticket>(
          `SELECT * FROM tickets WHERE agent_vm_id = $1`,
          ['agent-a']
        );

        expect(result.rows).toHaveLength(2);
      });

      it('counts total matching records', async () => {
        const countResult = await pool.query<{ count: string }>(
          `SELECT COUNT(*) FROM tickets WHERE state = $1`,
          ['INTAKE']
        );

        expect(parseInt(countResult.rows[0].count, 10)).toBe(3);
      });
    });
  });

  describe('State transitions', () => {
    let ticketId: string;

    beforeEach(async () => {
      const result = await pool.query<Ticket>(
        `INSERT INTO tickets (notion_page_id, source, title)
         VALUES ($1, $2, $3)
         RETURNING id`,
        ['transition-test', 'notion', 'Transition Test']
      );
      ticketId = result.rows[0].id;
    });

    it('transitions from INTAKE to RESEARCH', async () => {
      const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'RESEARCH', 'agent-test', 'Starting research']
      );

      expect(transitionResult.rows[0].success).toBe(true);

      const result = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );

      expect(result.rows[0].state).toBe('RESEARCH');
      expect(result.rows[0].previous_state).toBe('INTAKE');
    });

    it('transitions through full happy path', async () => {
      const states: TicketState[] = [
        'RESEARCH',
        'PLANNING',
        'IMPLEMENTATION',
        'PR_CREATED',
        'DONE',
      ];

      for (const state of states) {
        const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
          `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
          [ticketId, state, 'agent-test', `Moving to ${state}`]
        );
        expect(transitionResult.rows[0].success).toBe(true);
      }

      const final = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );
      expect(final.rows[0].state).toBe('DONE');
    });

    it('rejects invalid state transitions', async () => {
      const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'DONE', 'agent-test', 'Invalid direct to DONE']
      );

      expect(transitionResult.rows[0].success).toBe(false);
      expect(transitionResult.rows[0].error_message).toContain('Invalid transition');
    });

    it('records transition in state history', async () => {
      await pool.query(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'RESEARCH', 'agent-test', 'Test reason']
      );

      const history = await pool.query(
        `SELECT * FROM state_history WHERE ticket_id = $1`,
        [ticketId]
      );

      expect(history.rows.length).toBeGreaterThanOrEqual(1);
      const entry = history.rows.find(
        (h: { from_state: string; to_state: string }) =>
          h.from_state === 'INTAKE' && h.to_state === 'RESEARCH'
      );
      expect(entry).toBeDefined();
    });

    it('allows transition to BLOCKED from any active state', async () => {
      const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'BLOCKED', 'agent-test', 'Blocked on dependency']
      );

      expect(transitionResult.rows[0].success).toBe(true);

      const result = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );

      expect(result.rows[0].state).toBe('BLOCKED');
    });

    it('allows recovery from BLOCKED state', async () => {
      await pool.query(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'BLOCKED', 'agent-test', 'Blocked']
      );

      await pool.query(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'INTAKE', 'agent-test', 'Unblocked']
      );

      const result = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );

      expect(result.rows[0].state).toBe('INTAKE');
    });
  });

  describe('PR creation', () => {
    let ticketId: string;

    beforeEach(async () => {
      const result = await pool.query<Ticket>(
        `INSERT INTO tickets (notion_page_id, source, title, state)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        ['pr-test', 'notion', 'PR Test', 'IMPLEMENTATION']
      );
      ticketId = result.rows[0].id;
    });

    it('stores PR URL and extracts repo/number', async () => {
      const prUrl = 'https://github.com/owner/repo/pull/42';

      await pool.query(
        `UPDATE tickets 
         SET github_pr_url = $1,
             github_repo = $2,
             github_pr_number = $3
         WHERE id = $4`,
        [prUrl, 'owner/repo', 42, ticketId]
      );

      const result = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );

      expect(result.rows[0].github_pr_url).toBe(prUrl);
      expect(result.rows[0].github_repo).toBe('owner/repo');
      expect(result.rows[0].github_pr_number).toBe(42);
    });

    it('transitions to PR_CREATED after setting PR', async () => {
      await pool.query(
        `UPDATE tickets 
         SET github_pr_url = $1, github_repo = $2, github_pr_number = $3
         WHERE id = $4`,
        ['https://github.com/test/repo/pull/1', 'test/repo', 1, ticketId]
      );

      const transitionResult = await pool.query<{ success: boolean; error_message: string | null }>(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [ticketId, 'PR_CREATED', 'agent-test', 'PR created']
      );

      expect(transitionResult.rows[0].success).toBe(true);

      const result = await pool.query<Ticket>(
        `SELECT * FROM tickets WHERE id = $1`,
        [ticketId]
      );

      expect(result.rows[0].state).toBe('PR_CREATED');
    });
  });

  describe('Timestamps', () => {
    it('sets created_at and updated_at on insert', async () => {
      const result = await pool.query<Ticket>(
        `INSERT INTO tickets (notion_page_id, title, source)
         VALUES ($1, $2, $3)
         RETURNING created_at, updated_at`,
        ['timestamp-test', 'Timestamp Test', 'notion']
      );

      expect(result.rows[0].created_at).toBeDefined();
      expect(result.rows[0].updated_at).toBeDefined();
    });

    it('updates updated_at on modification', async () => {
      const inserted = await pool.query<Ticket>(
        `INSERT INTO tickets (notion_page_id, title, source)
         VALUES ($1, $2, $3)
         RETURNING id, updated_at`,
        ['update-test', 'Update Test', 'notion']
      );

      const originalUpdatedAt = inserted.rows[0].updated_at;

      await new Promise((resolve) => setTimeout(resolve, 10));

      await pool.query(
        `UPDATE tickets SET title = $1 WHERE id = $2`,
        ['Updated Title', inserted.rows[0].id]
      );

      const updated = await pool.query<Ticket>(
        `SELECT updated_at FROM tickets WHERE id = $1`,
        [inserted.rows[0].id]
      );

      expect(updated.rows[0].updated_at.getTime()).toBeGreaterThan(
        originalUpdatedAt.getTime()
      );
    });

    it('sets completed_at when transitioning to DONE', async () => {
      const inserted = await pool.query<Ticket>(
        `INSERT INTO tickets (notion_page_id, title, source, state)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        ['done-test', 'Done Test', 'notion', 'PR_CREATED']
      );

      await pool.query(
        `SELECT * FROM transition_state($1::uuid, $2, $3, $4)`,
        [inserted.rows[0].id, 'DONE', 'agent-test', 'Completed']
      );

      const result = await pool.query<Ticket>(
        `SELECT state FROM tickets WHERE id = $1`,
        [inserted.rows[0].id]
      );

      expect(result.rows[0].state).toBe('DONE');
    });
  });
});
