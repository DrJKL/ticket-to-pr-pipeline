-- migrate:up
CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  agent_id TEXT NOT NULL,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_path TEXT NOT NULL,
  request_method TEXT NOT NULL,
  request_body JSONB,
  response_status INTEGER,
  ip_address TEXT,
  user_agent TEXT,
  duration_ms INTEGER,
  error_message TEXT
);

CREATE INDEX idx_audit_log_timestamp ON audit_log (timestamp DESC);

CREATE INDEX idx_audit_log_agent_id ON audit_log (agent_id);

CREATE INDEX idx_audit_log_resource ON audit_log (resource_type, resource_id);

COMMENT ON TABLE audit_log IS 'Audit log for API mutations, tracking actor/timestamp for security and debugging';

COMMENT ON COLUMN audit_log.action IS 'Action performed, e.g. ticket.create, ticket.transition, ticket.claim';

COMMENT ON COLUMN audit_log.resource_type IS 'Type of resource, e.g. ticket, run';

COMMENT ON COLUMN audit_log.resource_id IS 'ID of the resource, nullable for list operations';

-- migrate:down
DROP INDEX IF EXISTS idx_audit_log_resource;

DROP INDEX IF EXISTS idx_audit_log_agent_id;

DROP INDEX IF EXISTS idx_audit_log_timestamp;

DROP TABLE audit_log;
