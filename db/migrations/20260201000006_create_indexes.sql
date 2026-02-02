-- migrate:up

-- tickets indexes
CREATE INDEX idx_tickets_state ON tickets(state);
CREATE INDEX idx_tickets_notion_page_id ON tickets(notion_page_id);
CREATE INDEX idx_tickets_github_repo_pr ON tickets(github_repo, github_pr_number) WHERE github_repo IS NOT NULL;
CREATE INDEX idx_tickets_state_changed_at ON tickets(state_changed_at);
CREATE INDEX idx_tickets_agent_vm_id ON tickets(agent_vm_id) WHERE agent_vm_id IS NOT NULL;

-- state_history indexes
CREATE INDEX idx_state_history_ticket_id ON state_history(ticket_id);
CREATE INDEX idx_state_history_created_at ON state_history(created_at);

-- sync_queue indexes (critical for worker performance)
CREATE INDEX idx_sync_queue_status_next_retry ON sync_queue(status, next_retry_at) 
    WHERE status IN ('PENDING', 'FAILED');
CREATE INDEX idx_sync_queue_ticket_id ON sync_queue(ticket_id);
CREATE INDEX idx_sync_queue_processing ON sync_queue(processed_by, status) 
    WHERE status = 'PROCESSING';

-- sync_outbox indexes
CREATE INDEX idx_sync_outbox_unpublished ON sync_outbox(created_at) WHERE published = FALSE;
CREATE INDEX idx_sync_outbox_ticket_id ON sync_outbox(ticket_id);

-- sync_log indexes
CREATE INDEX idx_sync_log_ticket_id ON sync_log(ticket_id) WHERE ticket_id IS NOT NULL;
CREATE INDEX idx_sync_log_created_at ON sync_log(created_at);
CREATE INDEX idx_sync_log_result ON sync_log(result) WHERE result = 'FAILURE';

-- migrate:down
DROP INDEX IF EXISTS idx_sync_log_result;
DROP INDEX IF EXISTS idx_sync_log_created_at;
DROP INDEX IF EXISTS idx_sync_log_ticket_id;
DROP INDEX IF EXISTS idx_sync_outbox_ticket_id;
DROP INDEX IF EXISTS idx_sync_outbox_unpublished;
DROP INDEX IF EXISTS idx_sync_queue_processing;
DROP INDEX IF EXISTS idx_sync_queue_ticket_id;
DROP INDEX IF EXISTS idx_sync_queue_status_next_retry;
DROP INDEX IF EXISTS idx_state_history_created_at;
DROP INDEX IF EXISTS idx_state_history_ticket_id;
DROP INDEX IF EXISTS idx_tickets_agent_vm_id;
DROP INDEX IF EXISTS idx_tickets_state_changed_at;
DROP INDEX IF EXISTS idx_tickets_github_repo_pr;
DROP INDEX IF EXISTS idx_tickets_notion_page_id;
DROP INDEX IF EXISTS idx_tickets_state;
