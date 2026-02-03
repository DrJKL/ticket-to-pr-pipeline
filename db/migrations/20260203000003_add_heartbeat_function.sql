-- migrate:up

-- Extend the lock on a ticket (heartbeat)
-- Only succeeds if the agent currently owns the lock and it hasn't expired
CREATE OR REPLACE FUNCTION heartbeat_ticket_lock(
    p_ticket_id UUID,
    p_agent_id TEXT,
    p_extension INTERVAL DEFAULT INTERVAL '30 minutes'
)
RETURNS TABLE(
    success BOOLEAN,
    new_expires_at TIMESTAMPTZ,
    error_message TEXT
) AS $$
DECLARE
    v_current_locked_by TEXT;
    v_current_expires_at TIMESTAMPTZ;
    v_new_expires_at TIMESTAMPTZ;
BEGIN
    -- Get current lock state with row lock
    SELECT t.locked_by, t.lock_expires_at
    INTO v_current_locked_by, v_current_expires_at
    FROM tickets t
    WHERE t.id = p_ticket_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT FALSE, NULL::TIMESTAMPTZ, 'Ticket not found'::TEXT;
        RETURN;
    END IF;

    -- Check if agent owns the lock
    IF v_current_locked_by IS NULL OR v_current_locked_by != p_agent_id THEN
        RETURN QUERY SELECT FALSE, NULL::TIMESTAMPTZ, 
            format('Lock not held by agent. Current holder: %s', COALESCE(v_current_locked_by, 'none'))::TEXT;
        RETURN;
    END IF;

    -- Check if lock has expired
    IF v_current_expires_at IS NULL OR v_current_expires_at < NOW() THEN
        RETURN QUERY SELECT FALSE, NULL::TIMESTAMPTZ, 'Lock has expired'::TEXT;
        RETURN;
    END IF;

    -- Extend the lock
    v_new_expires_at := NOW() + p_extension;
    
    UPDATE tickets
    SET lock_expires_at = v_new_expires_at
    WHERE id = p_ticket_id;

    RETURN QUERY SELECT TRUE, v_new_expires_at, NULL::TEXT;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION heartbeat_ticket_lock(UUID, TEXT, INTERVAL) IS 
    'Extend the lock expiration for a ticket owned by the specified agent';

-- migrate:down
DROP FUNCTION IF EXISTS heartbeat_ticket_lock(UUID, TEXT, INTERVAL);
