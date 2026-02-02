-- Test data for development and testing
-- Run with: dbmate seed or psql -f db/seed/test_data.sql

-- Clear existing test data (if any)
DELETE FROM sync_log WHERE ticket_id IN (
    SELECT id FROM tickets WHERE title LIKE '[TEST]%'
);
DELETE FROM sync_outbox WHERE ticket_id IN (
    SELECT id FROM tickets WHERE title LIKE '[TEST]%'
);
DELETE FROM sync_queue WHERE ticket_id IN (
    SELECT id FROM tickets WHERE title LIKE '[TEST]%'
);
DELETE FROM state_history WHERE ticket_id IN (
    SELECT id FROM tickets WHERE title LIKE '[TEST]%'
);
DELETE FROM tickets WHERE title LIKE '[TEST]%';

-- Test Ticket 1: In INTAKE state (new ticket)
INSERT INTO tickets (
    id,
    notion_page_id,
    title,
    state,
    source,
    metadata
) VALUES (
    '11111111-1111-1111-1111-111111111111',
    'notion-page-test-001',
    '[TEST] Implement user authentication',
    'INTAKE',
    'notion',
    '{"priority": "high", "labels": ["auth", "security"]}'
);

INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata)
VALUES (
    '11111111-1111-1111-1111-111111111111',
    NULL,
    'INTAKE',
    'ticket_created',
    'system',
    '{"source": "notion_webhook"}'
);

-- Test Ticket 2: In IMPLEMENTATION state (mid-pipeline)
INSERT INTO tickets (
    id,
    notion_page_id,
    title,
    state,
    previous_state,
    state_changed_at,
    source,
    agent_vm_id,
    metadata
) VALUES (
    '22222222-2222-2222-2222-222222222222',
    'notion-page-test-002',
    '[TEST] Add pagination to API endpoints',
    'IMPLEMENTATION',
    'PLANNING',
    NOW() - INTERVAL '2 hours',
    'notion',
    'agent-vm-abc123',
    '{"priority": "medium", "estimated_hours": 4}'
);

INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata)
VALUES 
    ('22222222-2222-2222-2222-222222222222', NULL, 'INTAKE', 'ticket_created', 'system', '{}'),
    ('22222222-2222-2222-2222-222222222222', 'INTAKE', 'RESEARCH', 'auto_advance', 'system', '{}'),
    ('22222222-2222-2222-2222-222222222222', 'RESEARCH', 'PLANNING', 'research_complete', 'agent', '{}'),
    ('22222222-2222-2222-2222-222222222222', 'PLANNING', 'IMPLEMENTATION', 'plan_approved', 'user', '{}');

-- Test Ticket 3: In PR_CREATED state (near completion)
INSERT INTO tickets (
    id,
    notion_page_id,
    title,
    state,
    previous_state,
    state_changed_at,
    github_pr_url,
    github_pr_number,
    github_repo,
    source,
    notion_status,
    notion_synced_at,
    metadata
) VALUES (
    '33333333-3333-3333-3333-333333333333',
    'notion-page-test-003',
    '[TEST] Fix database connection pooling',
    'PR_CREATED',
    'IMPLEMENTATION',
    NOW() - INTERVAL '30 minutes',
    'https://github.com/org/repo/pull/42',
    42,
    'org/repo',
    'notion',
    'In Review',
    NOW() - INTERVAL '25 minutes',
    '{"priority": "critical", "reviewer": "senior-dev"}'
);

INSERT INTO state_history (ticket_id, from_state, to_state, trigger, actor, metadata)
VALUES 
    ('33333333-3333-3333-3333-333333333333', NULL, 'INTAKE', 'ticket_created', 'system', '{}'),
    ('33333333-3333-3333-3333-333333333333', 'INTAKE', 'RESEARCH', 'auto_advance', 'system', '{}'),
    ('33333333-3333-3333-3333-333333333333', 'RESEARCH', 'PLANNING', 'research_complete', 'agent', '{}'),
    ('33333333-3333-3333-3333-333333333333', 'PLANNING', 'IMPLEMENTATION', 'plan_approved', 'user', '{}'),
    ('33333333-3333-3333-3333-333333333333', 'IMPLEMENTATION', 'PR_CREATED', 'pr_opened', 'agent', '{"pr_url": "https://github.com/org/repo/pull/42"}');

-- Add a sync queue item for ticket 3
INSERT INTO sync_queue (
    ticket_id,
    action,
    payload,
    status,
    idempotency_key
) VALUES (
    '33333333-3333-3333-3333-333333333333',
    'sync_notion_status',
    '{"new_status": "In Review"}',
    'COMPLETED',
    'sync-notion-33333333-pr-created'
);

-- Add a sync outbox item
INSERT INTO sync_outbox (
    ticket_id,
    action,
    payload,
    idempotency_key,
    published,
    published_at
) VALUES (
    '33333333-3333-3333-3333-333333333333',
    'pr_created_event',
    '{"pr_number": 42, "repo": "org/repo"}',
    'outbox-33333333-pr-created',
    TRUE,
    NOW() - INTERVAL '25 minutes'
);

-- Add sync log entries
INSERT INTO sync_log (ticket_id, action, source, result, duration_ms)
VALUES 
    ('33333333-3333-3333-3333-333333333333', 'sync_notion_status', 'worker', 'SUCCESS', 145),
    ('33333333-3333-3333-3333-333333333333', 'create_github_pr', 'agent', 'SUCCESS', 2340);
