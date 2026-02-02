-- migrate:up

-- Function to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at trigger to relevant tables
CREATE TRIGGER trigger_tickets_updated_at
    BEFORE UPDATE ON tickets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trigger_sync_queue_updated_at
    BEFORE UPDATE ON sync_queue
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at();

-- State machine transition validation and execution
CREATE OR REPLACE FUNCTION transition_state(
    p_ticket_id UUID,
    p_new_state TEXT,
    p_trigger TEXT,
    p_actor TEXT,
    p_metadata JSONB DEFAULT '{}'
)
RETURNS TABLE(success BOOLEAN, error_message TEXT) AS $$
DECLARE
    v_current_state TEXT;
    v_valid_transitions TEXT[];
BEGIN
    -- Get current state with row lock
    SELECT state INTO v_current_state
    FROM tickets
    WHERE id = p_ticket_id
    FOR UPDATE;
    
    IF NOT FOUND THEN
        RETURN QUERY SELECT FALSE, 'Ticket not found'::TEXT;
        RETURN;
    END IF;
    
    -- Define valid transitions per state machine
    v_valid_transitions := CASE v_current_state
        WHEN 'INTAKE' THEN ARRAY['RESEARCH', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'RESEARCH' THEN ARRAY['PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PLANNING' THEN ARRAY['IMPLEMENTATION', 'RESEARCH', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'IMPLEMENTATION' THEN ARRAY['PR_CREATED', 'PLANNING', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'PR_CREATED' THEN ARRAY['DONE', 'IMPLEMENTATION', 'BLOCKED', 'ABANDONED', 'FAILED']
        WHEN 'BLOCKED' THEN ARRAY['INTAKE', 'RESEARCH', 'PLANNING', 'IMPLEMENTATION', 'PR_CREATED', 'ABANDONED', 'FAILED']
        WHEN 'ABANDONED' THEN ARRAY[]::TEXT[]
        WHEN 'FAILED' THEN ARRAY['INTAKE']
        WHEN 'DONE' THEN ARRAY[]::TEXT[]
        ELSE ARRAY[]::TEXT[]
    END;
    
    -- Check if transition is valid
    IF NOT (p_new_state = ANY(v_valid_transitions)) THEN
        RETURN QUERY SELECT FALSE, 
            format('Invalid transition from %s to %s', v_current_state, p_new_state)::TEXT;
        RETURN;
    END IF;
    
    -- Perform the transition
    UPDATE tickets
    SET state = p_new_state,
        previous_state = v_current_state,
        state_changed_at = NOW()
    WHERE id = p_ticket_id;
    
    -- Record in state history
    INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata)
    VALUES (p_ticket_id, v_current_state, p_new_state, p_trigger, p_actor, p_metadata);
    
    RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql;

-- Claim a sync queue item with SKIP LOCKED for concurrent workers
CREATE OR REPLACE FUNCTION claim_sync_item(p_worker_id TEXT)
RETURNS TABLE(
    id UUID,
    ticket_id UUID,
    action TEXT,
    payload JSONB,
    retry_count INTEGER
) AS $$
DECLARE
    v_item_id UUID;
BEGIN
    -- Find and claim next available item
    UPDATE sync_queue sq
    SET status = 'PROCESSING',
        processed_by = p_worker_id,
        updated_at = NOW()
    WHERE sq.id = (
        SELECT sq2.id
        FROM sync_queue sq2
        WHERE sq2.status = 'PENDING'
            OR (sq2.status = 'FAILED' 
                AND sq2.retry_count < sq2.max_retries 
                AND sq2.next_retry_at <= NOW())
        ORDER BY sq2.created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
    )
    RETURNING sq.id INTO v_item_id;
    
    IF v_item_id IS NULL THEN
        RETURN;
    END IF;
    
    RETURN QUERY
    SELECT sq.id, sq.ticket_id, sq.action, sq.payload, sq.retry_count
    FROM sync_queue sq
    WHERE sq.id = v_item_id;
END;
$$ LANGUAGE plpgsql;

-- Check idempotency key existence
CREATE OR REPLACE FUNCTION check_idempotency(p_key TEXT)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM sync_queue WHERE idempotency_key = p_key
        UNION
        SELECT 1 FROM sync_outbox WHERE idempotency_key = p_key
    );
END;
$$ LANGUAGE plpgsql;

-- migrate:down
DROP FUNCTION IF EXISTS check_idempotency(TEXT);
DROP FUNCTION IF EXISTS claim_sync_item(TEXT);
DROP FUNCTION IF EXISTS transition_state(UUID, TEXT, TEXT, TEXT, JSONB);
DROP TRIGGER IF EXISTS trigger_sync_queue_updated_at ON sync_queue;
DROP TRIGGER IF EXISTS trigger_tickets_updated_at ON tickets;
DROP FUNCTION IF EXISTS update_updated_at();
