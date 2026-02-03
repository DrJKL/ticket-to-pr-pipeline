#!/usr/bin/env tsx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool } from '@pipeline/db';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface RollbackResult {
  runId: string;
  success: boolean;
  ticketId?: string;
  error?: string;
}

function extractNotionIdFromUrl(url: string): string | null {
  const match = url.match(/notion\.so\/(?:[^/]+\/)?([a-f0-9]{32})/i);
  return match ? match[1] : null;
}

function normalizeNotionPageId(id: string): string {
  const clean = id.replace(/-/g, '');
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    const content = await fs.promises.readFile(filePath, 'utf-8');
    return JSON.parse(content) as T;
  } catch {
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const all = args.includes('--all');
  const specificRun = args.find((a) => !a.startsWith('--'));

  if (!all && !specificRun) {
    console.error('Usage: rollback-migration.ts [--dry-run] [--all | <run-id>]');
    console.error('');
    console.error('Options:');
    console.error('  --all       Roll back all migrated tickets');
    console.error('  --dry-run   Show what would be deleted without making changes');
    console.error('  <run-id>    Roll back a specific run by ID');
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error('Error: DATABASE_URL environment variable is required');
    process.exit(1);
  }

  const runsDir = path.resolve(__dirname, '..', '..', 'runs');

  console.log('='.repeat(60));
  console.log(`Rollback Migration${dryRun ? ' (DRY RUN)' : ''}`);
  console.log('='.repeat(60));

  const pool = getPool();
  const client = await pool.connect();
  const results: RollbackResult[] = [];

  try {
    await client.query('BEGIN');

    if (all) {
      const ticketsResult = await client.query<{
        id: string;
        notion_page_id: string;
        metadata: Record<string, unknown>;
      }>(
        `SELECT id, notion_page_id, metadata FROM tickets
         WHERE metadata->>'migratedFrom' = 'runs-directory'`
      );

      console.log(`\nFound ${ticketsResult.rows.length} migrated tickets to roll back.\n`);

      for (const ticket of ticketsResult.rows) {
        const runId = (ticket.metadata.originalRunId as string) ?? ticket.notion_page_id;
        console.log(`Rolling back: ${runId} (${ticket.id})`);

        if (!dryRun) {
          await client.query('DELETE FROM tickets WHERE id = $1', [ticket.id]);
        }

        results.push({
          runId,
          success: true,
          ticketId: ticket.id,
        });
      }
    } else if (specificRun) {
      const runDir = path.join(runsDir, specificRun);
      const ticketPath = path.join(runDir, 'ticket.json');

      interface LocalTicketJson {
        pageId?: string;
        notionPageId?: string;
        fullId?: string;
        url: string;
      }

      const ticket = await readJson<LocalTicketJson>(ticketPath);
      if (!ticket) {
        console.error(`No ticket.json found for run: ${specificRun}`);
        await client.query('ROLLBACK');
        await closePool();
        process.exit(1);
      }

      const notionPageId =
        ticket.pageId ??
        ticket.notionPageId ??
        ticket.fullId ??
        extractNotionIdFromUrl(ticket.url);

      if (!notionPageId) {
        console.error(`No Notion page ID found for run: ${specificRun}`);
        await client.query('ROLLBACK');
        await closePool();
        process.exit(1);
      }

      const normalizedPageId = normalizeNotionPageId(notionPageId);
      const ticketResult = await client.query<{ id: string }>(
        'SELECT id FROM tickets WHERE notion_page_id = $1',
        [normalizedPageId]
      );

      if (ticketResult.rows.length === 0) {
        console.log(`No Cloud SQL ticket found for run: ${specificRun}`);
        results.push({
          runId: specificRun,
          success: false,
          error: 'Not found in Cloud SQL',
        });
      } else {
        const ticketId = ticketResult.rows[0].id;
        console.log(`Rolling back: ${specificRun} (${ticketId})`);

        if (!dryRun) {
          await client.query('DELETE FROM tickets WHERE id = $1', [ticketId]);
        }

        results.push({
          runId: specificRun,
          success: true,
          ticketId,
        });
      }
    }

    if (!dryRun) {
      await client.query('COMMIT');
      console.log('\nTransaction committed.');
    } else {
      await client.query('ROLLBACK');
    }
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('Transaction rolled back due to error:', e);
    process.exit(1);
  } finally {
    client.release();
  }

  const succeeded = results.filter((r) => r.success);
  const failed = results.filter((r) => !r.success);

  console.log('\n' + '='.repeat(60));
  console.log('Rollback Summary');
  console.log('='.repeat(60));
  console.log(`Total:     ${results.length}`);
  console.log(`Succeeded: ${succeeded.length}`);
  console.log(`Failed:    ${failed.length}`);

  if (failed.length > 0) {
    console.log('\nFailed:');
    for (const f of failed) {
      console.log(`  - ${f.runId}: ${f.error}`);
    }
  }

  if (dryRun) {
    console.log('\nThis was a dry run. No changes were made.');
    console.log('Run without --dry-run to perform the actual rollback.');
  }

  await closePool();
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('Rollback failed:', e);
  closePool().finally(() => process.exit(1));
});
