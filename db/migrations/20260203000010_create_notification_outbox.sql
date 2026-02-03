-- migrate:up
-- Create notification_outbox table for Slack notifications
-- This follows the transactional outbox pattern for reliable message delivery

CREATE TABLE notification_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    notification_type TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    published BOOLEAN NOT NULL DEFAULT FALSE,
    published_at TIMESTAMPTZ,
    retry_count INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for processing unpublished notifications in order
CREATE INDEX idx_notification_outbox_pending
    ON notification_outbox (created_at ASC)
    WHERE published = FALSE;

-- Index for querying by ticket
CREATE INDEX idx_notification_outbox_ticket_id
    ON notification_outbox (ticket_id);

-- Index for monitoring/cleanup of old published notifications
CREATE INDEX idx_notification_outbox_published_at
    ON notification_outbox (published_at)
    WHERE published = TRUE;

COMMENT ON TABLE notification_outbox IS 'Transactional outbox for Slack notifications';
COMMENT ON COLUMN notification_outbox.notification_type IS 'Type: PR_MERGED, MAX_RETRIES, TICKET_BLOCKED, SYNC_FAILURE';
COMMENT ON COLUMN notification_outbox.payload IS 'Notification-specific data (title, URLs, metadata)';
COMMENT ON COLUMN notification_outbox.retry_count IS 'Number of failed send attempts';

-- migrate:down
DROP TABLE IF EXISTS notification_outbox;
