import { PubSub } from '@google-cloud/pubsub';

const pubsub = new PubSub();

const ACTION_TO_TOPIC: Record<string, string> = {
  pr_check: 'pr-check-requests',
  update_status: 'notion-sync-requests',
  update_pr_url: 'notion-sync-requests',
  mark_done: 'notion-sync-requests',
};

export function getTopicForAction(action: string): string | undefined {
  return ACTION_TO_TOPIC[action];
}

export interface DLQMessage {
  ticket_id: string;
  action: string;
  retry_count?: number;
  queue_item_id?: string;
  error?: string;
  [key: string]: unknown;
}

export async function republish(
  message: DLQMessage,
  topicName: string
): Promise<string> {
  const topic = pubsub.topic(topicName);
  const data = Buffer.from(JSON.stringify(message));
  const messageId = await topic.publishMessage({ data });
  return messageId;
}
