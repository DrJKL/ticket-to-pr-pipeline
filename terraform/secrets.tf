resource "google_secret_manager_secret" "database_url" {
  secret_id = "database-url-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "google_secret_manager_secret_version" "database_url" {
  secret      = google_secret_manager_secret.database_url.id
  secret_data = "postgresql://${google_sql_user.pipeline.name}:${random_password.db_password.result}@${google_sql_database_instance.pipeline.private_ip_address}:5432/${google_sql_database.pipeline.name}?sslmode=no-verify"
}

resource "google_secret_manager_secret" "github_token" {
  secret_id = "github-token-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "google_secret_manager_secret" "notion_api_key" {
  secret_id = "notion-api-key-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "google_secret_manager_secret" "slack_webhook" {
  secret_id = "slack-webhook-url-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "google_secret_manager_secret" "slack_bot_token" {
  secret_id = "slack-bot-token-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "google_secret_manager_secret" "pipeline_api_key" {
  secret_id = "pipeline-api-key-${local.env_suffix}"

  replication {
    auto {}
  }

  labels = local.labels
}

resource "random_password" "pipeline_api_key" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret_version" "pipeline_api_key" {
  secret      = google_secret_manager_secret.pipeline_api_key.id
  secret_data = random_password.pipeline_api_key.result
}
