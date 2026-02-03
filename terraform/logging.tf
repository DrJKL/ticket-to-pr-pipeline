# Cloud Logging Export to Grafana Cloud
#
# This file contains resources for exporting Cloud Run logs
# to Grafana Cloud via Pub/Sub. The actual Grafana integration requires
# manual setup in the Grafana Cloud UI to configure the Pub/Sub subscription.
#
# Prerequisites:
# 1. Grafana Cloud account with GCP integration enabled
# 2. Service account for Grafana with Pub/Sub Subscriber role
# 3. Grafana Cloud data source configured for GCP

# Pub/Sub topic for log export
resource "google_pubsub_topic" "logs_export" {
  name   = "logs-export-${local.env_suffix}"
  labels = local.labels

  message_retention_duration = "86400s" # 24 hours
}

# Pub/Sub subscription for Grafana Cloud
# The Grafana service account will consume from this subscription
resource "google_pubsub_subscription" "grafana_logs" {
  name  = "grafana-logs-sub-${local.env_suffix}"
  topic = google_pubsub_topic.logs_export.id

  ack_deadline_seconds       = 60
  message_retention_duration = "604800s" # 7 days
  retain_acked_messages      = false

  expiration_policy {
    ttl = "" # Never expire
  }

  labels = local.labels
}

# IAM binding for Grafana service account to consume logs
resource "google_pubsub_subscription_iam_member" "grafana_subscriber" {
  count        = var.grafana_service_account_email != "" ? 1 : 0
  subscription = google_pubsub_subscription.grafana_logs.name
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:${var.grafana_service_account_email}"
}

# Log sink to export Cloud Run logs to Pub/Sub
resource "google_logging_project_sink" "cloud_run_logs" {
  name        = "cloud-run-logs-export-${local.env_suffix}"
  destination = "pubsub.googleapis.com/${google_pubsub_topic.logs_export.id}"

  # Filter for Cloud Run logs from pipeline services
  filter = <<-EOT
    resource.type="cloud_run_revision"
    AND (
      resource.labels.service_name="api-gateway-${local.env_suffix}"
      OR resource.labels.service_name="notion-sync-${local.env_suffix}"
      OR resource.labels.service_name="pr-checker-${local.env_suffix}"
      OR resource.labels.service_name="retry-worker-${local.env_suffix}"
    )
  EOT

  unique_writer_identity = true
}

# Grant the log sink's writer identity permission to publish to Pub/Sub
resource "google_pubsub_topic_iam_member" "log_sink_publisher" {
  topic  = google_pubsub_topic.logs_export.name
  role   = "roles/pubsub.publisher"
  member = google_logging_project_sink.cloud_run_logs.writer_identity
}

# Optional: Log sink for error-only logs (smaller volume, faster alerts)
resource "google_logging_project_sink" "error_logs" {
  name        = "error-logs-export-${local.env_suffix}"
  destination = "pubsub.googleapis.com/${google_pubsub_topic.logs_export.id}"

  filter = <<-EOT
    resource.type="cloud_run_revision"
    AND severity >= "ERROR"
    AND (
      resource.labels.service_name="api-gateway-${local.env_suffix}"
      OR resource.labels.service_name="notion-sync-${local.env_suffix}"
      OR resource.labels.service_name="pr-checker-${local.env_suffix}"
      OR resource.labels.service_name="retry-worker-${local.env_suffix}"
    )
  EOT

  unique_writer_identity = true
}
