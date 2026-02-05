-- migrate:up

-- Update transition_state function to accept and store agent context
-- This version adds p_agent_context parameter and updates last_context on tickets
CREATE OR REPLACE FUNCTION transition_state(
    p_ticket_id UUID,
    p_new_state TEXT,
    p_trigger TEXT,
    p_actor TEXT,
    p_metadata JSONB DEFAULT '{}',
    p_agent_context JSONB DEFAULT NULL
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
    
    -- Perform the transition, updating last_context if provided
    UPDATE tickets
    SET state = p_new_state,
        previous_state = v_current_state,
        state_changed_at = NOW(),
        last_context = COALESCE(p_agent_context, last_context)
    WHERE id = p_ticket_id;
    
    -- Record in state history with agent_context
    INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata, agent_context)
    VALUES (p_ticket_id, v_current_state, p_new_state, p_trigger, p_actor, p_metadata, p_agent_context);
    
    RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql;

-- migrate:down
-- Restore original function without agent_context parameter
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
    SELECT state INTO v_current_state
    FROM tickets
    WHERE id = p_ticket_id
    FOR UPDATE;
    
    IF NOT FOUND THEN
        RETURN QUERY SELECT FALSE, 'Ticket not found'::TEXT;
        RETURN;
    END IF;
    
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
    
    IF NOT (p_new_state = ANY(v_valid_transitions)) THEN
        RETURN QUERY SELECT FALSE, 
            format('Invalid transition from %s to %s', v_current_state, p_new_state)::TEXT;
        RETURN;
    END IF;
    
    UPDATE tickets
    SET state = p_new_state,
        previous_state = v_current_state,
        state_changed_at = NOW()
    WHERE id = p_ticket_id;
    
    INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata)
    VALUES (p_ticket_id, v_current_state, p_new_state, p_trigger, p_actor, p_metadata);
    
    RETURN QUERY SELECT TRUE, NULL::TEXT;
END;
$$ LANGUAGE plpgsql;
