#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from '@pipeline/db';
import type { PoolClient } from 'pg';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface LocalTicketJson {
  id: string;
  pageId?: string;
  notionPageId?: string;
  fullId?: string;
  url: string;
  title: string;
  taskId?: string;
  status?: string;
  description?: string;
  source?: 'notion' | 'github';
  githubIssueUrl?: string;
  githubOwner?: string;
  githubRepo?: string;
  githubIssueNumber?: number;
  priority?: string;
  isBug?: boolean;
  errorMessages?: string[];
  reproductionDetails?: Record<string, unknown>;
  stepsToReproduce?: string[];
  workarounds?: string;
  additionalContext?: string;
  relatedDocs?: string;
  slackLink?: string;
  githubPR?: string | null;
  project?: string;
  fetchedAt?: string;
  [key: string]: unknown;
}

interface LocalStatusJson {
  ticketId: string;
  ticketUrl: string;
  status: string;
  prNumber?: number;
  prUrl?: string;
  planApproved?: boolean;
  planApprovedAt?: string;
  researchCompletedAt?: string;
  startedAt?: string;
  lastUpdated?: string;
  notionWrites?: NotionWriteRecord[];
  [key: string]: unknown;
}

interface NotionWriteRecord {
  field: string;
  value: unknown;
  previousValue: unknown;
  at: string;
  skill: string;
  success: boolean;
}

interface MigrationResult {
  runId: string;
  success: boolean;
  ticketId?: string;
  action?: 'created' | 'updated' | 'skipped';
  error?: string;
}

const STATUS_MAP: Record<string, string> = {
  intake: 'INTAKE',
  research: 'RESEARCH',
  planning: 'PLANNING',
  implementing: 'IMPLEMENTATION',
  implementation: 'IMPLEMENTATION',
  'pr-created': 'PR_CREATED',
  'pr_created': 'PR_CREATED',
  done: 'DONE',
  blocked: 'BLOCKED',
  abandoned: 'ABANDONED',
  failed: 'FAILED',
};

async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

function extractNotionIdFromUrl(url: string): string | null {
  const match = url.match(/notion\.so\/(?:[^/]+\/)?([a-f0-9]{32})/i);
  return match ? match[1] : null;
}

function normalizeNotionPageId(id: string): string {
  const clean = id.replace(/-/g, '');
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

function extractPrInfo(prUrl: string): { repo: string; prNumber: number } | null {
  const match = prUrl.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
  if (!match) return null;
  return { repo: match[1], prNumber: parseInt(match[2], 10) };
}

async function ticketExists(client: PoolClient, notionPageId: string): Promise<string | null> {
  const result = await client.query(
    'SELECT id FROM tickets WHERE notion_page_id = $1',
    [notionPageId]
  );
  return result.rows[0]?.id ?? null;
}

async function insertTicket(
  client: PoolClient,
  data: {
    notionPageId: string;
    title: string;
    state: string;
    prUrl: string | null;
    prNumber: number | null;
    githubRepo: string | null;
    metadata: Record<string, unknown>;
    createdAt: Date | null;
    updatedAt: Date | null;
  }
): Promise<string> {
  const result = await client.query(
    `INSERT INTO tickets (
      notion_page_id, title, state, github_pr_url, github_pr_number, github_repo,
      metadata, source, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'notion', COALESCE($8, NOW()), COALESCE($9, NOW()))
    RETURNING id`,
    [
      data.notionPageId,
      data.title,
      data.state,
      data.prUrl,
      data.prNumber,
      data.githubRepo,
      JSON.stringify(data.metadata),
      data.createdAt,
      data.updatedAt,
    ]
  );
  return result.rows[0].id;
}

async function insertStateHistory(
  client: PoolClient,
  ticketId: string,
  fromState: string | null,
  toState: string,
  trigger: string,
  actor: string,
  metadata: Record<string, unknown>,
  createdAt: Date
): Promise<void> {
  await client.query(
    `INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [ticketId, fromState, toState, trigger, actor, JSON.stringify(metadata), createdAt]
  );
}

async function migrateRun(
  poolClient: PoolClient,
  runDir: string,
  runId: string,
  force: boolean
): Promise<MigrationResult> {
  const ticketPath = path.join(runDir, 'ticket.json');
  const statusPath = path.join(runDir, 'status.json');

  const ticket = await readJson<LocalTicketJson>(ticketPath);
  if (!ticket) {
    return { runId, success: false, error: 'No ticket.json found' };
  }

  const status = await readJson<LocalStatusJson>(statusPath);
  const oldStatus = status?.status?.toLowerCase() ?? 'intake';
  const targetState = STATUS_MAP[oldStatus] ?? 'INTAKE';

  const notionPageId =
    ticket.pageId ??
    ticket.notionPageId ??
    ticket.fullId ??
    extractNotionIdFromUrl(ticket.url);

  if (!notionPageId) {
    return { runId, success: false, error: 'No Notion page ID found' };
  }

  const normalizedPageId = normalizeNotionPageId(notionPageId);
  const prInfo = status?.prUrl ? extractPrInfo(status.prUrl) : null;

  const metadata: Record<string, unknown> = {
    migratedFrom: 'runs-directory',
    originalRunId: runId,
    migratedAt: new Date().toISOString(),
    ...(ticket.taskId && { taskId: ticket.taskId }),
    ...(ticket.description && { description: ticket.description }),
    ...(ticket.priority && { priority: ticket.priority }),
    ...(ticket.isBug !== undefined && { isBug: ticket.isBug }),
    ...(ticket.errorMessages && { errorMessages: ticket.errorMessages }),
    ...(ticket.reproductionDetails && { reproductionDetails: ticket.reproductionDetails }),
    ...(ticket.stepsToReproduce && { stepsToReproduce: ticket.stepsToReproduce }),
    ...(ticket.workarounds && { workarounds: ticket.workarounds }),
    ...(ticket.additionalContext && { additionalContext: ticket.additionalContext }),
    ...(ticket.slackLink && { slackLink: ticket.slackLink }),
    ...(status?.notionWrites && { notionWrites: status.notionWrites }),
    ...(status?.planApproved !== undefined && { planApproved: status.planApproved }),
    ...(status?.planApprovedAt && { planApprovedAt: status.planApprovedAt }),
    ...(status?.researchCompletedAt && { researchCompletedAt: status.researchCompletedAt }),
  };

  const createdAt = status?.startedAt ? new Date(status.startedAt) : null;
  const updatedAt = status?.lastUpdated ? new Date(status.lastUpdated) : null;

  const existingId = await ticketExists(poolClient, normalizedPageId);
  if (existingId && !force) {
    console.log(`  Skipping (already exists): ${existingId}`);
    return { runId, success: true, ticketId: existingId, action: 'skipped' };
  }

  if (existingId && force) {
    await poolClient.query('DELETE FROM tickets WHERE id = $1', [existingId]);
    console.log(`  Removed existing ticket for re-migration: ${existingId}`);
  }

  const ticketId = await insertTicket(poolClient, {
    notionPageId: normalizedPageId,
    title: ticket.title,
    state: targetState,
    prUrl: status?.prUrl ?? null,
    prNumber: prInfo?.prNumber ?? null,
    githubRepo: prInfo?.repo ?? null,
    metadata,
    createdAt,
    updatedAt,
  });

  await insertStateHistory(
    poolClient,
    ticketId,
    null,
    'INTAKE',
    'migration',
    'migrate-local-to-cloud',
    { source: 'initial' },
    createdAt ?? new Date()
  );

  if (targetState !== 'INTAKE') {
    await insertStateHistory(
      poolClient,
      ticketId,
      'INTAKE',
      targetState,
      'migration',
      'migrate-local-to-cloud',
      { source: 'migrated-from-status', originalStatus: oldStatus },
      updatedAt ?? new Date()
    );
  }

  console.log(`  Created ticket: ${ticketId} (state: ${targetState})`);
  return { runId, success: true, ticketId, action: 'created' };
}

async function dryRunMigration(runsDir: string, entries: string[]): Promise<MigrationResult[]> {
  const results: MigrationResult[] = [];

  for (const runId of entries) {
    console.log(`Processing: ${runId}`);
    const runDir = path.join(runsDir, runId);
    const ticketPath = path.join(runDir, 'ticket.json');
    const statusPath = path.join(runDir, 'status.json');

    const ticket = await readJson<LocalTicketJson>(ticketPath);
    if (!ticket) {
      results.push({ runId, success: false, error: 'No ticket.json found' });
      console.log(`  FAILED: No ticket.json found\n`);
      continue;
    }

    const status = await readJson<LocalStatusJson>(statusPath);
    const oldStatus = status?.status?.toLowerCase() ?? 'intake';
    const targetState = STATUS_MAP[oldStatus] ?? 'INTAKE';

    const notionPageId =
      ticket.pageId ??
      ticket.notionPageId ??
      ticket.fullId ??
      extractNotionIdFromUrl(ticket.url);

    if (!notionPageId) {
      results.push({ runId, success: false, error: 'No Notion page ID found' });
      console.log(`  FAILED: No Notion page ID found\n`);
      continue;
    }

    const normalizedPageId = normalizeNotionPageId(notionPageId);

    console.log(`  Title: ${ticket.title}`);
    console.log(`  Notion Page ID: ${normalizedPageId}`);
    console.log(`  Status: ${oldStatus} -> ${targetState}`);
    if (status?.prUrl) {
      console.log(`  PR: ${status.prUrl}`);
    }
    console.log('');

    results.push({ runId, success: true, ticketId: normalizedPageId, action: 'created' });
  }

  return results;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const specificRun = args.find((a) => !a.startsWith('--'));

  if (!dryRun && !process.env.DATABASE_URL) {
    console.error('Error: DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const runsDir = path.resolve(__dirname, '..', '..', 'runs');

  console.log('='.repeat(60));
  console.log(`Migration: Local JSON -> Cloud SQL${dryRun ? ' (DRY RUN)' : ''}`);
  console.log('='.repeat(60));
  console.log(`Runs directory: ${runsDir}`);
  console.log(`Force mode: ${force}`);
  console.log('');

  let entries: string[];
  if (specificRun) {
    const runPath = path.join(runsDir, specificRun);
    if (!fs.existsSync(runPath)) {
      console.error(`Run directory not found: ${specificRun}`);
      process.exit(1);
    }
    entries = [specificRun];
  } else {
    const dirEntries = await fs.promises.readdir(runsDir, { withFileTypes: true });
    entries = dirEntries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name);
  }

  console.log(`Found ${entries.length} run(s) to process\n`);

  let results: MigrationResult[];

  if (dryRun) {
    results = await dryRunMigration(runsDir, entries);
  } else {
    const pool = getPool();
    const client = await pool.connect();
    results = [];

    try {
      await client.query('BEGIN');

      for (const runId of entries) {
        console.log(`Processing: ${runId}`);
        const runDir = path.join(runsDir, runId);
        const result = await migrateRun(client, runDir, runId, force);
        results.push(result);

        if (!result.success) {
          console.log(`  FAILED: ${result.error}`);
        }
        console.log('');
      }

      await client.query('COMMIT');
      console.log('Transaction committed.\n');
    } catch (e) {
      await client.query('ROLLBACK');
      console.error('Transaction rolled back due to error:', e);
      process.exit(1);
    } finally {
      client.release();
    }

    await closePool();
  }

  const created = results.filter((r) => r.action === 'created');
  const skipped = results.filter((r) => r.action === 'skipped');
  const failed = results.filter((r) => !r.success);

  console.log('='.repeat(60));
  console.log('Migration Summary');
  console.log('='.repeat(60));
  console.log(`Total:   ${results.length}`);
  console.log(`Created: ${created.length}`);
  console.log(`Skipped: ${skipped.length}`);
  console.log(`Failed:  ${failed.length}`);

  if (failed.length > 0) {
    console.log('\nFailed runs:');
    for (const f of failed) {
      console.log(`  - ${f.runId}: ${f.error}`);
    }
  }

  if (dryRun) {
    console.log('\nThis was a dry run. No changes were made.');
    console.log('Run without --dry-run to perform the actual migration.');
  }

  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('Migration failed:', e);
  closePool().finally(() => process.exit(1));
});
