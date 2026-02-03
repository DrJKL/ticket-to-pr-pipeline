#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from '@pipeline/db';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface LocalTicketJson {
  id: string;
  pageId?: string;
  notionPageId?: string;
  fullId?: string;
  url: string;
  title: string;
  [key: string]: unknown;
}

interface LocalStatusJson {
  ticketId: string;
  status: string;
  prNumber?: number;
  prUrl?: string;
  [key: string]: unknown;
}

interface ValidationResult {
  runId: string;
  valid: boolean;
  issues: string[];
  cloudTicketId?: string;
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

interface CloudTicket {
  id: string;
  notion_page_id: string;
  title: string;
  state: string;
  github_pr_url: string | null;
  github_pr_number: number | null;
  metadata: Record<string, unknown>;
}

async function validateRun(
  pool: ReturnType<typeof getPool>,
  runDir: string,
  runId: string
): Promise<ValidationResult> {
  const issues: string[] = [];
  const ticketPath = path.join(runDir, 'ticket.json');
  const statusPath = path.join(runDir, 'status.json');

  const ticket = await readJson<LocalTicketJson>(ticketPath);
  if (!ticket) {
    return { runId, valid: false, issues: ['No ticket.json found'] };
  }

  const status = await readJson<LocalStatusJson>(statusPath);
  const notionPageId =
    ticket.pageId ??
    ticket.notionPageId ??
    ticket.fullId ??
    extractNotionIdFromUrl(ticket.url);

  if (!notionPageId) {
    return { runId, valid: false, issues: ['No Notion page ID found'] };
  }

  const normalizedPageId = normalizeNotionPageId(notionPageId);

  const result = await pool.query<CloudTicket>(
    `SELECT id, notion_page_id, title, state, github_pr_url, github_pr_number, metadata
     FROM tickets WHERE notion_page_id = $1`,
    [normalizedPageId]
  );

  if (result.rows.length === 0) {
    return { runId, valid: false, issues: ['Not found in Cloud SQL'] };
  }

  const cloud = result.rows[0];
  const expectedState = STATUS_MAP[status?.status?.toLowerCase() ?? 'intake'] ?? 'INTAKE';

  if (cloud.title !== ticket.title) {
    issues.push(`Title mismatch: local="${ticket.title}" cloud="${cloud.title}"`);
  }

  if (cloud.state !== expectedState) {
    issues.push(`State mismatch: expected="${expectedState}" cloud="${cloud.state}"`);
  }

  if (status?.prUrl && cloud.github_pr_url !== status.prUrl) {
    issues.push(`PR URL mismatch: local="${status.prUrl}" cloud="${cloud.github_pr_url}"`);
  }

  if (status?.prNumber && cloud.github_pr_number !== status.prNumber) {
    issues.push(`PR number mismatch: local=${status.prNumber} cloud=${cloud.github_pr_number}`);
  }

  const metadata = cloud.metadata as Record<string, unknown>;
  if (metadata.originalRunId !== runId) {
    issues.push(`Missing originalRunId in metadata`);
  }

  return {
    runId,
    valid: issues.length === 0,
    issues,
    cloudTicketId: cloud.id,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const verbose = args.includes('--verbose') || args.includes('-v');
  const specificRun = args.find((a) => !a.startsWith('-'));

  if (!process.env.DATABASE_URL) {
    console.error('Error: DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const runsDir = path.resolve(__dirname, '..', '..', 'runs');

  console.log('='.repeat(60));
  console.log('Validation: Local JSON vs Cloud SQL');
  console.log('='.repeat(60));
  console.log(`Runs directory: ${runsDir}`);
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

  console.log(`Validating ${entries.length} run(s)...\n`);

  const pool = getPool();
  const results: ValidationResult[] = [];

  for (const runId of entries) {
    const runDir = path.join(runsDir, runId);
    const result = await validateRun(pool, runDir, runId);
    results.push(result);

    if (verbose || !result.valid) {
      const status = result.valid ? '✓' : '✗';
      console.log(`${status} ${runId}`);
      if (result.issues.length > 0) {
        for (const issue of result.issues) {
          console.log(`    - ${issue}`);
        }
      }
    }
  }

  const valid = results.filter((r) => r.valid);
  const invalid = results.filter((r) => !r.valid);

  console.log('\n' + '='.repeat(60));
  console.log('Validation Summary');
  console.log('='.repeat(60));
  console.log(`Total:   ${results.length}`);
  console.log(`Valid:   ${valid.length}`);
  console.log(`Invalid: ${invalid.length}`);

  if (invalid.length > 0 && !verbose) {
    console.log('\nRun with --verbose to see all validation details.');
  }

  const historyResult = await pool.query<{ count: string }>(
    'SELECT COUNT(*) as count FROM state_history'
  );
  const ticketResult = await pool.query<{ count: string }>(
    'SELECT COUNT(*) as count FROM tickets'
  );

  console.log('\nCloud SQL Stats:');
  console.log(`  Tickets:       ${ticketResult.rows[0].count}`);
  console.log(`  State History: ${historyResult.rows[0].count}`);

  await closePool();
  process.exit(invalid.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('Validation failed:', e);
  closePool().finally(() => process.exit(1));
});
