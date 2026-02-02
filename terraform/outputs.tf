output "database_instance_name" {
  description = "Cloud SQL instance name"
  value       = google_sql_database_instance.pipeline.name
}

output "database_connection_name" {
  description = "Cloud SQL connection name"
  value       = google_sql_database_instance.pipeline.connection_name
}

output "pubsub_topics" {
  description = "PubSub topic names"
  value = {
    pr_check_requests    = google_pubsub_topic.pr_check_requests.name
    notion_sync_requests = google_pubsub_topic.notion_sync_requests.name
    dead_letter_queue    = google_pubsub_topic.dead_letter_queue.name
  }
}

output "service_accounts" {
  description = "Service account emails"
  value = {
    pipeline_api  = google_service_account.pipeline_api.email
    pr_checker    = google_service_account.pr_checker.email
    notion_sync   = google_service_account.notion_sync.email
    retry_worker  = google_service_account.retry_worker.email
  }
}

output "secret_ids" {
  description = "Secret Manager secret IDs"
  value = {
    database_url     = google_secret_manager_secret.database_url.secret_id
    github_token     = google_secret_manager_secret.github_token.secret_id
    notion_api_key   = google_secret_manager_secret.notion_api_key.secret_id
    slack_webhook    = google_secret_manager_secret.slack_webhook.secret_id
    pipeline_api_key = google_secret_manager_secret.pipeline_api_key.secret_id
  }
}
