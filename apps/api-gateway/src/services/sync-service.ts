import { PubSub, Topic } from '@google-cloud/pubsub';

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

export interface SyncRequest {
  ticketId: string;
  priority: 'high' | 'normal' | 'low';
  requestedAt: string;
  requestedBy?: string;
}

export async function queueSync(
  ticketId: string,
  priority: 'high' | 'normal' | 'low',
  agentId: string | null
): Promise<string> {
  const topic = getSyncTopic();

  const message: SyncRequest = {
    ticketId,
    priority,
    requestedAt: new Date().toISOString(),
    requestedBy: agentId || undefined,
  };

  const messageId = await topic.publishMessage({
    json: message,
    attributes: {
      priority,
      ticketId,
    },
  });

  console.log(`Published sync request for ticket ${ticketId}, messageId: ${messageId}`);

  return messageId;
}

export async function closePubSub(): Promise<void> {
  if (pubsub) {
    await pubsub.close();
    pubsub = null;
    syncTopic = null;
  }
}
