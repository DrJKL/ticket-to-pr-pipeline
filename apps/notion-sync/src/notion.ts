import { Client, APIResponseError } from '@notionhq/client';

let notionClient: Client | null = null;

export function getNotionClient(): Client {
  if (!notionClient) {
    const apiKey = process.env.NOTION_API_KEY;
    if (!apiKey) {
      throw new Error('NOTION_API_KEY environment variable is required');
    }
    notionClient = new Client({ auth: apiKey });
  }
  return notionClient;
}

export interface NotionUpdateResult {
  success: boolean;
  retryAfterMs?: number;
  error?: string;
}

export async function updatePageStatus(
  pageId: string,
  status: string
): Promise<NotionUpdateResult> {
  try {
    const client = getNotionClient();

    await client.pages.update({
      page_id: pageId,
      properties: {
        Status: {
          select: {
            name: status,
          },
        },
      },
    });

    return { success: true };
  } catch (error) {
    return handleNotionError(error);
  }
}

export async function updatePagePRUrl(
  pageId: string,
  prUrl: string
): Promise<NotionUpdateResult> {
  try {
    const client = getNotionClient();

    await client.pages.update({
      page_id: pageId,
      properties: {
        'PR URL': {
          url: prUrl,
        },
      },
    });

    return { success: true };
  } catch (error) {
    return handleNotionError(error);
  }
}

export async function markPageDone(pageId: string): Promise<NotionUpdateResult> {
  try {
    const client = getNotionClient();

    await client.pages.update({
      page_id: pageId,
      properties: {
        Status: {
          select: {
            name: 'Done',
          },
        },
      },
    });

    return { success: true };
  } catch (error) {
    return handleNotionError(error);
  }
}

function handleNotionError(error: unknown): NotionUpdateResult {
  if (error instanceof APIResponseError) {
    if (error.status === 429) {
      const headers = error.headers as Record<string, string> | undefined;
      const retryAfterHeader = headers?.['retry-after'];
      const retryAfterMs = retryAfterHeader
        ? parseInt(retryAfterHeader, 10) * 1000
        : 1000;
      return {
        success: false,
        retryAfterMs,
        error: 'Rate limited by Notion API',
      };
    }

    return {
      success: false,
      error: `Notion API error: ${error.code} - ${error.message}`,
    };
  }

  if (error instanceof Error) {
    return {
      success: false,
      error: error.message,
    };
  }

  return {
    success: false,
    error: 'Unknown error occurred',
  };
}
