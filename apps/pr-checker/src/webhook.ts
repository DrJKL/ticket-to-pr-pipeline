import { PubSub } from '@google-cloud/pubsub';
import type { Pool } from 'pg';

const PR_CHECK_TOPIC = process.env.PR_CHECK_TOPIC || 'pr-check-requests';

let pubsub: PubSub | null = null;

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub();
  }
  return pubsub;
}

export interface PullRequestWebhookPayload {
  action: string;
  pull_request: {
    merged: boolean;
    html_url: string;
    number: number;
  };
  repository: {
    full_name: string;
  };
}

export async function handleGitHubWebhook(
  pool: Pool,
  payload: PullRequestWebhookPayload
): Promise<{ processed: boolean; ticketId?: string }> {
  if (payload.action !== 'closed') {
    return { processed: false };
  }

  if (!payload.pull_request.merged) {
    return { processed: false };
  }

  const prUrl = payload.pull_request.html_url;

  const result = await pool.query<{ id: string }>(
    `
    SELECT id
    FROM tickets
    WHERE github_pr_url = $1
      AND state = 'PR_CREATED'
  `,
    [prUrl]
  );

  if (result.rows.length === 0) {
    console.log(`No matching ticket found for PR: ${prUrl}`);
    return { processed: false };
  }

  const ticketId = result.rows[0].id;

  const pubsub = getPubSub();
  const topic = pubsub.topic(PR_CHECK_TOPIC);

  await topic.publishMessage({
    json: {
      type: 'single',
      ticketId,
    },
  });

  console.log(`Published immediate check for ticket ${ticketId}`);
  return { processed: true, ticketId };
}
