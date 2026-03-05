resource "google_service_account" "pipeline_api" {
  account_id   = "pipeline-api-${local.env_suffix}"
  display_name = "Pipeline API Service Account"
  description  = "Service account for the Pipeline API"
}

resource "google_service_account" "pr_checker" {
  account_id   = "pr-checker-${local.env_suffix}"
  display_name = "PR Checker Service Account"
  description  = "Service account for the PR Checker worker"
}

resource "google_service_account" "notion_sync" {
  account_id   = "notion-sync-${local.env_suffix}"
  display_name = "Notion Sync Service Account"
  description  = "Service account for the Notion Sync worker"
}

resource "google_service_account" "retry_worker" {
  account_id   = "retry-worker-${local.env_suffix}"
  display_name = "Retry Worker Service Account"
  description  = "Service account for the Retry Worker"
}

resource "google_service_account" "orchestrator" {
  account_id   = "orchestrator-${local.env_suffix}"
  display_name = "Orchestrator Service Account"
  description  = "Service account for the Orchestrator service"
}

resource "google_project_iam_member" "pipeline_api_cloudsql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_project_iam_member" "pr_checker_cloudsql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_project_iam_member" "notion_sync_cloudsql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.notion_sync.email}"
}

resource "google_project_iam_member" "retry_worker_cloudsql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.retry_worker.email}"
}

resource "google_project_iam_member" "orchestrator_cloudsql" {
  project = var.project_id
  role    = "roles/cloudsql.client"
  member  = "serviceAccount:${google_service_account.orchestrator.email}"
}

resource "google_project_iam_member" "pipeline_api_pubsub_publisher" {
  project = var.project_id
  role    = "roles/pubsub.publisher"
  member  = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_project_iam_member" "pr_checker_pubsub_subscriber" {
  project = var.project_id
  role    = "roles/pubsub.subscriber"
  member  = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_project_iam_member" "notion_sync_pubsub_subscriber" {
  project = var.project_id
  role    = "roles/pubsub.subscriber"
  member  = "serviceAccount:${google_service_account.notion_sync.email}"
}

resource "google_project_iam_member" "retry_worker_pubsub_subscriber" {
  project = var.project_id
  role    = "roles/pubsub.subscriber"
  member  = "serviceAccount:${google_service_account.retry_worker.email}"
}

locals {
  secret_accessor_bindings = [
    { sa = google_service_account.pipeline_api.email, secrets = [
      google_secret_manager_secret.database_url.secret_id,
      google_secret_manager_secret.github_token.secret_id,
      google_secret_manager_secret.notion_api_key.secret_id,
      google_secret_manager_secret.slack_webhook.secret_id,
      google_secret_manager_secret.pipeline_api_key.secret_id,
    ] },
    { sa = google_service_account.pr_checker.email, secrets = [
      google_secret_manager_secret.database_url.secret_id,
      google_secret_manager_secret.github_token.secret_id,
    ] },
    { sa = google_service_account.notion_sync.email, secrets = [
      google_secret_manager_secret.database_url.secret_id,
      google_secret_manager_secret.notion_api_key.secret_id,
    ] },
    { sa = google_service_account.retry_worker.email, secrets = [
      google_secret_manager_secret.database_url.secret_id,
      google_secret_manager_secret.slack_webhook.secret_id,
    ] },
    { sa = google_service_account.orchestrator.email, secrets = [
      google_secret_manager_secret.database_url.secret_id,
      google_secret_manager_secret.github_token.secret_id,
      google_secret_manager_secret.notion_api_key.secret_id,
      google_secret_manager_secret.slack_bot_token.secret_id,
    ] },
  ]
}

resource "google_secret_manager_secret_iam_member" "pipeline_api_database_url" {
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_secret_manager_secret_iam_member" "pipeline_api_github_token" {
  secret_id = google_secret_manager_secret.github_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_secret_manager_secret_iam_member" "pipeline_api_notion_api_key" {
  secret_id = google_secret_manager_secret.notion_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_secret_manager_secret_iam_member" "pipeline_api_slack_webhook" {
  secret_id = google_secret_manager_secret.slack_webhook.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_secret_manager_secret_iam_member" "pipeline_api_pipeline_api_key" {
  secret_id = google_secret_manager_secret.pipeline_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pipeline_api.email}"
}

resource "google_secret_manager_secret_iam_member" "pr_checker_database_url" {
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_secret_manager_secret_iam_member" "pr_checker_github_token" {
  secret_id = google_secret_manager_secret.github_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.pr_checker.email}"
}

resource "google_secret_manager_secret_iam_member" "notion_sync_database_url" {
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.notion_sync.email}"
}

resource "google_secret_manager_secret_iam_member" "notion_sync_notion_api_key" {
  secret_id = google_secret_manager_secret.notion_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.notion_sync.email}"
}

resource "google_secret_manager_secret_iam_member" "retry_worker_database_url" {
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.retry_worker.email}"
}

resource "google_secret_manager_secret_iam_member" "retry_worker_slack_webhook" {
  secret_id = google_secret_manager_secret.slack_webhook.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.retry_worker.email}"
}

resource "google_secret_manager_secret_iam_member" "orchestrator_database_url" {
  secret_id = google_secret_manager_secret.database_url.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.orchestrator.email}"
}

resource "google_secret_manager_secret_iam_member" "orchestrator_github_token" {
  secret_id = google_secret_manager_secret.github_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.orchestrator.email}"
}

resource "google_secret_manager_secret_iam_member" "orchestrator_notion_api_key" {
  secret_id = google_secret_manager_secret.notion_api_key.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.orchestrator.email}"
}

resource "google_secret_manager_secret_iam_member" "orchestrator_slack_bot_token" {
  secret_id = google_secret_manager_secret.slack_bot_token.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.orchestrator.email}"
}

# Service account for metrics operations
resource "google_service_account" "metrics_writer" {
  account_id   = "metrics-writer-${local.env_suffix}"
  display_name = "Metrics Writer Service Account"
  description  = "Service account for writing metrics to Cloud Storage"
}

# Grant objectCreator to metrics writer (append-only writes)
resource "google_storage_bucket_iam_member" "metrics_writer_creator" {
  bucket = google_storage_bucket.metrics.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${google_service_account.metrics_writer.email}"
}

# Grant objectViewer to metrics writer (read access)
resource "google_storage_bucket_iam_member" "metrics_writer_viewer" {
  bucket = google_storage_bucket.metrics.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${google_service_account.metrics_writer.email}"
}
