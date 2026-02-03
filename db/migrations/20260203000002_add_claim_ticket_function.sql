-- migrate:up

-- Claim a ticket with lease-based locking
-- Uses FOR UPDATE SKIP LOCKED to handle concurrent claiming
CREATE OR REPLACE FUNCTION claim_ticket(
    p_agent_id TEXT,
    p_preferred_states TEXT[] DEFAULT ARRAY['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION'],
    p_lease_duration INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE(
    id UUID,
    notion_page_id TEXT,
    github_issue_url TEXT,
    github_issue_id INTEGER,
    github_issue_repo TEXT,
    state TEXT,
    previous_state TEXT,
    state_changed_at TIMESTAMPTZ,
    title TEXT,
    source TEXT,
    github_pr_url TEXT,
    github_pr_number INTEGER,
    github_repo TEXT,
    notion_status TEXT,
    notion_synced_at TIMESTAMPTZ,
    notion_sync_error TEXT,
    agent_vm_id TEXT,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    metadata JSONB,
    locked_by TEXT,
    locked_at TIMESTAMPTZ,
    lock_expires_at TIMESTAMPTZ
) AS $$
DECLARE
    v_ticket_id UUID;
BEGIN
    -- Find and claim next available ticket
    -- Prioritizes tickets by preferred state order, then by created_at
    UPDATE tickets t
    SET locked_by = p_agent_id,
        locked_at = NOW(),
        lock_expires_at = NOW() + p_lease_duration,
        agent_vm_id = p_agent_id
    WHERE t.id = (
        SELECT t2.id
        FROM tickets t2
        WHERE t2.state = ANY(p_preferred_states)
          AND (t2.lock_expires_at IS NULL OR t2.lock_expires_at < NOW())
        ORDER BY
            array_position(p_preferred_states, t2.state),
            t2.created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
    )
    RETURNING t.id INTO v_ticket_id;

    IF v_ticket_id IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        t.id,
        t.notion_page_id,
        t.github_issue_url,
        t.github_issue_id,
        t.github_issue_repo,
        t.state,
        t.previous_state,
        t.state_changed_at,
        t.title,
        t.source,
        t.github_pr_url,
        t.github_pr_number,
        t.github_repo,
        t.notion_status,
        t.notion_synced_at,
        t.notion_sync_error,
        t.agent_vm_id,
        t.created_at,
        t.updated_at,
        t.completed_at,
        t.metadata,
        t.locked_by,
        t.locked_at,
        t.lock_expires_at
    FROM tickets t
    WHERE t.id = v_ticket_id;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION claim_ticket(TEXT, TEXT[], INTERVAL) IS 
    'Atomically claim the next available ticket with lease-based locking';

-- migrate:down
DROP FUNCTION IF EXISTS claim_ticket(TEXT, TEXT[], INTERVAL);
