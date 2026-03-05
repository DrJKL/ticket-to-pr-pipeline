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
    pipeline_api = google_service_account.pipeline_api.email
    pr_checker   = google_service_account.pr_checker.email
    notion_sync  = google_service_account.notion_sync.email
    retry_worker = google_service_account.retry_worker.email
    orchestrator = google_service_account.orchestrator.email
  }
}

output "secret_ids" {
  description = "Secret Manager secret IDs"
  value = {
    database_url     = google_secret_manager_secret.database_url.secret_id
    github_token     = google_secret_manager_secret.github_token.secret_id
    notion_api_key   = google_secret_manager_secret.notion_api_key.secret_id
    slack_webhook    = google_secret_manager_secret.slack_webhook.secret_id
    slack_bot_token  = google_secret_manager_secret.slack_bot_token.secret_id
    pipeline_api_key = google_secret_manager_secret.pipeline_api_key.secret_id
  }
}

output "cloud_run_urls" {
  description = "Cloud Run service URLs"
  value = {
    api_gateway  = google_cloud_run_v2_service.api_gateway.uri
    pr_checker   = google_cloud_run_v2_service.pr_checker.uri
    notion_sync  = google_cloud_run_v2_service.notion_sync.uri
    retry_worker = google_cloud_run_v2_service.retry_worker.uri
    orchestrator = google_cloud_run_v2_service.orchestrator.uri
  }
}

output "redis_host" {
  description = "Redis instance host"
  value       = google_redis_instance.cache.host
}

output "vpc_connector" {
  description = "VPC Access Connector name"
  value       = google_vpc_access_connector.connector.name
}

output "logs_export_topic" {
  description = "Pub/Sub topic for log export to Grafana"
  value       = google_pubsub_topic.logs_export.id
}

output "grafana_subscription" {
  description = "Pub/Sub subscription for Grafana Cloud"
  value       = google_pubsub_subscription.grafana_logs.id
}
