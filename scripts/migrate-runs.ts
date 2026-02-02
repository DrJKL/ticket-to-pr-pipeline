#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PipelineClient } from '@pipeline/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface OldTicketJson {
  id: string;
  pageId?: string;
  notionPageId?: string;
  fullId?: string;
  url: string;
  title: string;
  taskId?: string;
  description?: string;
  source?: 'notion' | 'github';
  githubIssueUrl?: string;
  githubOwner?: string;
  githubRepo?: string;
  githubIssueNumber?: number;
  [key: string]: unknown;
}

interface OldStatusJson {
  ticketId: string;
  ticketUrl: string;
  status: string;
  prNumber?: number;
  prUrl?: string;
  startedAt?: string;
  lastUpdated?: string;
  [key: string]: unknown;
}

const STATUS_MAP: Record<string, string> = {
  intake: 'INTAKE',
  research: 'RESEARCH',
  planning: 'PLANNING',
  implementing: 'IMPLEMENTATION',
  'pr-created': 'PR_CREATED',
  done: 'DONE',
  blocked: 'BLOCKED',
  failed: 'FAILED',
};

const TRANSITION_PATH: Record<string, string[]> = {
  INTAKE: [],
  RESEARCH: ['RESEARCH'],
  PLANNING: ['RESEARCH', 'PLANNING'],
  IMPLEMENTATION: ['RESEARCH', 'PLANNING', 'IMPLEMENTATION'],
  PR_CREATED: ['RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'PR_CREATED'],
  DONE: ['RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'PR_CREATED', 'DONE'],
  BLOCKED: ['BLOCKED'],
  FAILED: ['FAILED'],
};

interface MigrationResult {
  runId: string;
  success: boolean;
  ticketId?: string;
  error?: string;
}

async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function migrateRun(
  client: PipelineClient,
  runDir: string,
  runId: string,
  dryRun: boolean
): Promise<MigrationResult> {
  const ticketPath = path.join(runDir, 'ticket.json');
  const statusPath = path.join(runDir, 'status.json');

  const ticket = await readJson<OldTicketJson>(ticketPath);
  if (!ticket) {
    return { runId, success: false, error: 'No ticket.json found' };
  }

  const status = await readJson<OldStatusJson>(statusPath);
  const oldStatus = status?.status ?? 'intake';
  const targetState = STATUS_MAP[oldStatus] ?? 'INTAKE';

  const extractNotionIdFromUrl = (url: string): string | null => {
    const match = url.match(/notion\.so\/(?:[^/]+\/)?([a-f0-9]{32})/i);
    return match ? match[1] : null;
  };

  const notionPageId =
    ticket.pageId ?? ticket.notionPageId ?? ticket.fullId ?? extractNotionIdFromUrl(ticket.url);
  const isGitHubSource = ticket.source === 'github' || ticket.githubIssueUrl != null;

  if (!notionPageId && !isGitHubSource) {
    return { runId, success: false, error: 'No Notion page ID found in ticket.json' };
  }

  if (isGitHubSource) {
    return { runId, success: false, error: 'GitHub-sourced tickets not yet supported' };
  }

  if (dryRun) {
    console.log(`[DRY RUN] Would migrate: ${runId}`);
    console.log(`  Title: ${ticket.title}`);
    console.log(`  Notion Page ID: ${notionPageId}`);
    console.log(`  Status: ${oldStatus} -> ${targetState}`);
    if (status?.prUrl) {
      console.log(`  PR URL: ${status.prUrl}`);
    }
    return { runId, success: true, ticketId: notionPageId };
  }

  try {
    const existing = await client.findByNotionId(notionPageId);
    let ticketId: string;

    if (existing) {
      console.log(`  Ticket already exists: ${existing.id}`);
      ticketId = existing.id;
    } else {
      const metadata: Record<string, unknown> = {
        migratedFrom: 'runs-directory',
        originalRunId: runId,
        ...(ticket.taskId && { taskId: ticket.taskId }),
        ...(ticket.description && { description: ticket.description }),
      };

      const created = await client.createTicket({
        notion_page_id: notionPageId,
        title: ticket.title,
        source: 'notion',
        metadata,
      });
      ticketId = created.id;
      console.log(`  Created ticket: ${ticketId}`);
    }

    const transitions = TRANSITION_PATH[targetState] || [];
    for (const state of transitions) {
      try {
        await client.transitionState(ticketId, state, 'migration-script');
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!msg.includes('already in state') && !msg.includes('Invalid transition')) {
          throw e;
        }
      }
    }

    if (status?.prUrl && targetState === 'PR_CREATED') {
      await client.setPRCreated(ticketId, status.prUrl);
    }

    return { runId, success: true, ticketId };
  } catch (e) {
    console.error('Migration error:', e);
    const error = e instanceof Error ? e.message : String(e);
    return { runId, success: false, error: error || 'Unknown error' };
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');

  const apiUrl = process.env.PIPELINE_API_URL ?? 'http://localhost:3000';
  const agentId = process.env.PIPELINE_AGENT_ID ?? 'migration-script';

  if (!process.env.PIPELINE_API_KEY && !dryRun) {
    console.error('Error: PIPELINE_API_KEY environment variable is required');
    process.exit(1);
  }

  const client = new PipelineClient({ apiUrl, agentId });
  const runsDir = path.resolve(__dirname, '..', 'runs');

  console.log(`Migration starting${dryRun ? ' (DRY RUN)' : ''}`);
  console.log(`Runs directory: ${runsDir}`);
  console.log(`API URL: ${apiUrl}`);
  console.log('');

  const entries = await fs.promises.readdir(runsDir, { withFileTypes: true });
  const runDirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name);

  console.log(`Found ${runDirs.length} run directories\n`);

  const results: MigrationResult[] = [];

  for (const runId of runDirs) {
    console.log(`Processing: ${runId}`);
    const runDir = path.join(runsDir, runId);
    const result = await migrateRun(client, runDir, runId, dryRun);
    results.push(result);

    if (!result.success) {
      console.log(`  FAILED: ${result.error}`);
    }
    console.log('');
  }

  const succeeded = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);

  console.log('='.repeat(50));
  console.log('Migration Summary');
  console.log('='.repeat(50));
  console.log(`Total:     ${results.length}`);
  console.log(`Succeeded: ${succeeded.length}`);
  console.log(`Failed:    ${failed.length}`);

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
  process.exit(1);
});
