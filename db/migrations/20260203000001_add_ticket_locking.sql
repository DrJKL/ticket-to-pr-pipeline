-- migrate:up

-- Add locking columns to tickets table
ALTER TABLE tickets
  ADD COLUMN locked_by TEXT,
  ADD COLUMN locked_at TIMESTAMPTZ,
  ADD COLUMN lock_expires_at TIMESTAMPTZ;

-- Index for finding unlocked tickets efficiently
CREATE INDEX idx_tickets_lock_expires_at ON tickets (lock_expires_at)
  WHERE lock_expires_at IS NOT NULL;

-- Index for finding tickets by locking agent
CREATE INDEX idx_tickets_locked_by ON tickets (locked_by)
  WHERE locked_by IS NOT NULL;

COMMENT ON COLUMN tickets.locked_by IS 'Agent ID that currently holds the lock';
COMMENT ON COLUMN tickets.locked_at IS 'When the lock was initially acquired';
COMMENT ON COLUMN tickets.lock_expires_at IS 'When the lock expires if not renewed';

-- migrate:down
DROP INDEX IF EXISTS idx_tickets_locked_by;
DROP INDEX IF EXISTS idx_tickets_lock_expires_at;
ALTER TABLE tickets
  DROP COLUMN IF EXISTS lock_expires_at,
  DROP COLUMN IF EXISTS locked_at,
  DROP COLUMN IF EXISTS locked_by;
