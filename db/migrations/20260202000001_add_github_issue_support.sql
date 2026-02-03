-- migrate:up
ALTER TABLE tickets ALTER COLUMN notion_page_id DROP NOT NULL;

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS github_issue_url TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS github_issue_id INTEGER;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS github_issue_repo TEXT;

-- Drop the unique constraint first (which depends on the index), then the index
ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_notion_page_id_key;
DROP INDEX IF EXISTS tickets_notion_page_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS tickets_notion_page_id_unique ON tickets (notion_page_id) WHERE notion_page_id IS NOT NULL;
CREATE UNIQUE INDEX tickets_github_issue_unique ON tickets (github_issue_repo, github_issue_id) WHERE github_issue_id IS NOT NULL;

ALTER TABLE tickets ADD CONSTRAINT tickets_has_source_id CHECK (
  notion_page_id IS NOT NULL OR github_issue_url IS NOT NULL
);

COMMENT ON COLUMN tickets.github_issue_url IS 'Full URL to the GitHub issue (e.g., https://github.com/owner/repo/issues/123)';
COMMENT ON COLUMN tickets.github_issue_id IS 'GitHub issue number extracted from URL';
COMMENT ON COLUMN tickets.github_issue_repo IS 'GitHub repository in owner/repo format';

-- migrate:down
ALTER TABLE tickets DROP CONSTRAINT IF EXISTS tickets_has_source_id;
DROP INDEX IF EXISTS tickets_github_issue_unique;
DROP INDEX IF EXISTS tickets_notion_page_id_unique;
CREATE UNIQUE INDEX tickets_notion_page_id_key ON tickets (notion_page_id);
ALTER TABLE tickets DROP COLUMN IF EXISTS github_issue_repo;
ALTER TABLE tickets DROP COLUMN IF EXISTS github_issue_id;
ALTER TABLE tickets DROP COLUMN IF EXISTS github_issue_url;
ALTER TABLE tickets ALTER COLUMN notion_page_id SET NOT NULL;
