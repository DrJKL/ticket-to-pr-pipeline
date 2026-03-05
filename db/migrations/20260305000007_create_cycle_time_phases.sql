-- migrate:up
CREATE TABLE cycle_time_phases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID REFERENCES tickets (id),
  phase TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  duration_ms INT,
  UNIQUE (ticket_id, phase)
);

-- migrate:down
DROP TABLE IF EXISTS cycle_time_phases;
