-- migrate:up

-- Release a lock on a ticket
-- Only succeeds if the agent currently owns the lock
CREATE OR REPLACE FUNCTION release_ticket_lock(
    p_ticket_id UUID,
    p_agent_id TEXT
)
RETURNS TABLE(
    success BOOLEAN,
    error_message TEXT
) AS $$
DECLARE
    v_current_locked_by TEXT;
BEGIN
    -- Get current lock state with row lock
    SELECT t.locked_by
    INTO v_current_locked_by
    FROM tickets t
    WHERE t.id = p_ticket_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT FALSE, 'Ticket not found'::TEXT;
        RETURN;
    END IF;

    -- Check if agent owns the lock (or lock is already released)
    IF v_current_locked_by IS NOT NULL AND v_current_locked_by != p_agent_id THEN
        RETURN QUERY SELECT FALSE, 
            format('Lock held by different agent: %s', v_current_locked_by)::TEXT;
        RETURN;
    END IF;

    -- Release the lock
    UPDATE tickets
    SET locked_by = NULL,
        locked_at = NULL,
        lock_expires_at = NULL
    WHERE id = p_ticket_id;

    RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION release_ticket_lock(UUID, TEXT) IS 
    'Release the lock on a ticket owned by the specified agent';

-- migrate:down
DROP FUNCTION IF EXISTS release_ticket_lock(UUID, TEXT);
