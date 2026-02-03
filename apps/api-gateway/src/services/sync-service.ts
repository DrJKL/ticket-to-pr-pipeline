import { PubSub, Topic } from '@google-cloud/pubsub';
import { createLogger } from '@pipeline/logger';

const logger = createLogger({ service: 'api-gateway' });

let pubsub: PubSub | null = null;
let syncTopic: Topic | null = null;

const TOPIC_NAME = 'notion-sync-requests';

function getPubSub(): PubSub {
  if (!pubsub) {
    pubsub = new PubSub();
  }
  return pubsub;
}

function getSyncTopic(): Topic {
  if (!syncTopic) {
    syncTopic = getPubSub().topic(TOPIC_NAME);
  }
  return syncTopic;
}

export interface SyncPayload {
  status?: string;
  prUrl?: string;
}

export interface SyncRequest {
  ticketId: string;
  notionPageId: string;
  action: 'update_status' | 'update_pr_url' | 'mark_done';
  payload: SyncPayload;
  idempotencyKey: string;
  priority: 'high' | 'normal' | 'low';
  requestedAt: string;
  requestedBy?: string;
}

export async function queueSync(
  ticketId: string,
  notionPageId: string,
  action: 'update_status' | 'update_pr_url' | 'mark_done',
  payload: SyncPayload,
  priority: 'high' | 'normal' | 'low',
  agentId: string | null
): Promise<string> {
  const topic = getSyncTopic();

  const idempotencyKey = `${ticketId}-${action}-${Date.now()}`;

  const message: SyncRequest = {
    ticketId,
    notionPageId,
    action,
    payload,
    idempotencyKey,
    priority,
    requestedAt: new Date().toISOString(),
    requestedBy: agentId || undefined,
  };

  const messageId = await topic.publishMessage({
    json: message,
    attributes: {
      priority,
      ticketId,
      action,
    },
  });

  logger.info({ ticketId, action, messageId }, 'Published sync request');

  return messageId;
}

export async function closePubSub(): Promise<void> {
  if (pubsub) {
    await pubsub.close();
    pubsub = null;
    syncTopic = null;
  }
}
