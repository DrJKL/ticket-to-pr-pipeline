# Cloud Monitoring alerting policies with Slack webhook notification

# Webhook notification channel (for Slack incoming webhooks)
resource "google_monitoring_notification_channel" "slack_webhook" {
  display_name = "Pipeline Slack Alerts (${var.environment})"
  type         = "webhook_tokenauth"

  labels = {
    url = data.google_secret_manager_secret_version.slack_webhook.secret_data
  }

  description = "Slack webhook for pipeline alerts"
}

data "google_secret_manager_secret_version" "slack_webhook" {
  secret  = "slack-webhook-url-${var.environment}"
  project = var.project_id
}

# Alert: Cloud Run service errors (5xx responses)
resource "google_monitoring_alert_policy" "cloud_run_errors" {
  display_name = "Cloud Run 5xx Error Rate (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "High error rate on Cloud Run services"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND resource.labels.project_id = "${var.project_id}"
        AND metric.type = "run.googleapis.com/request_count"
        AND metric.labels.response_code_class = "5xx"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 5

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_RATE"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Cloud Run service is returning 5xx errors. Check Cloud Logging for details."
    mime_type = "text/markdown"
  }
}

# Alert: Cloud Run service latency
resource "google_monitoring_alert_policy" "cloud_run_latency" {
  display_name = "Cloud Run High Latency (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "P95 latency > 5s"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND resource.labels.project_id = "${var.project_id}"
        AND metric.type = "run.googleapis.com/request_latencies"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 5000 # 5 seconds in ms

      aggregations {
        alignment_period     = "60s"
        per_series_aligner   = "ALIGN_PERCENTILE_95"
        cross_series_reducer = "REDUCE_MAX"
        group_by_fields      = ["resource.label.service_name"]
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Cloud Run service P95 latency is above 5 seconds."
    mime_type = "text/markdown"
  }
}

# Alert: Pub/Sub DLQ messages (indicates failures)
resource "google_monitoring_alert_policy" "pubsub_dlq" {
  display_name = "Pub/Sub Dead Letter Queue Messages (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Messages in DLQ"

    condition_threshold {
      filter = <<-EOT
        resource.type = "pubsub_subscription"
        AND resource.labels.project_id = "${var.project_id}"
        AND resource.labels.subscription_id = monitoring.regex.full_match(".*-dlq")
        AND metric.type = "pubsub.googleapis.com/subscription/num_undelivered_messages"
      EOT

      duration        = "60s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "3600s"
  }

  documentation {
    content   = "Messages are accumulating in the dead letter queue. Check the retry-worker logs."
    mime_type = "text/markdown"
  }
}

# Alert: Cloud SQL connection failures
resource "google_monitoring_alert_policy" "cloudsql_connections" {
  display_name = "Cloud SQL Connection Issues (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Connection failures"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloudsql_database"
        AND resource.labels.project_id = "${var.project_id}"
        AND metric.type = "cloudsql.googleapis.com/database/network/connections"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_LT"
      threshold_value = 1

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MIN"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Cloud SQL has no active connections. Services may be unable to reach the database."
    mime_type = "text/markdown"
  }
}

# Log-based metric for sync failures
resource "google_logging_metric" "sync_failures" {
  name   = "pipeline/sync_failures"
  filter = <<-EOT
    resource.type = "cloud_run_revision"
    AND jsonPayload.error IS NOT NULL
    AND jsonPayload.service =~ "notion-sync|pr-checker"
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key         = "service"
      value_type  = "STRING"
      description = "Service that failed"
    }
  }

  label_extractors = {
    "service" = "EXTRACT(jsonPayload.service)"
  }
}

# Orchestrator event processing rate
resource "google_logging_metric" "orchestrator_events" {
  name   = "orchestrator/events_processed"
  filter = <<-EOT
    resource.type = "cloud_run_revision"
    AND resource.labels.service_name = "orchestrator"
    AND jsonPayload.msg =~ "processing event|event processed|processEvent"
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key         = "event_type"
      value_type  = "STRING"
      description = "Type of orchestrator event"
    }
  }

  label_extractors = {
    "event_type" = "EXTRACT(jsonPayload.eventType)"
  }
}

# Orchestrator dispatch latency
resource "google_logging_metric" "orchestrator_dispatch_latency" {
  name   = "orchestrator/dispatch_latency"
  filter = <<-EOT
    resource.type = "cloud_run_revision"
    AND resource.labels.service_name = "orchestrator"
    AND jsonPayload.msg =~ "dispatch.*complet|dispatched"
    AND jsonPayload.durationMs IS NOT NULL
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "ms"
  }

  value_extractor = "EXTRACT(jsonPayload.durationMs)"

  bucket_options {
    explicit_buckets {
      bounds = [100, 500, 1000, 5000, 10000, 30000, 60000]
    }
  }
}

# Orchestrator shadow decisions per minute
resource "google_logging_metric" "orchestrator_shadow_decisions" {
  name   = "orchestrator/shadow_decisions"
  filter = <<-EOT
    resource.type = "cloud_run_revision"
    AND resource.labels.service_name = "orchestrator"
    AND jsonPayload.msg =~ "shadow.*action|shadow.*decision|logShadowAction"
  EOT

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    labels {
      key         = "action_type"
      value_type  = "STRING"
      description = "Type of shadow action"
    }
  }

  label_extractors = {
    "action_type" = "EXTRACT(jsonPayload.actionType)"
  }
}

# Alert on sync failures
resource "google_monitoring_alert_policy" "sync_failures" {
  display_name = "Pipeline Sync Failures (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Sync failure rate"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND metric.type = "logging.googleapis.com/user/pipeline/sync_failures"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 3

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Multiple sync failures detected. Check notion-sync and pr-checker logs."
    mime_type = "text/markdown"
  }

  depends_on = [google_logging_metric.sync_failures]
}

# Alert: Orchestrator poll failures
resource "google_monitoring_alert_policy" "orchestrator_poll_failures" {
  display_name = "Orchestrator Poll Failures (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Poll error rate"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND resource.labels.service_name = "orchestrator"
        AND metric.type = "run.googleapis.com/request_count"
        AND metric.labels.response_code_class = "5xx"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 3

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Orchestrator is experiencing poll failures. Check GitHub/Notion API connectivity and credentials."
    mime_type = "text/markdown"
  }
}

# Alert: High queue depth
resource "google_monitoring_alert_policy" "orchestrator_queue_depth" {
  display_name = "Orchestrator High Queue Depth (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Queue depth > 20 for 5 min"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND resource.labels.service_name = "orchestrator"
        AND metric.type = "logging.googleapis.com/user/orchestrator/events_processed"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 20

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "3600s"
  }

  documentation {
    content   = "Orchestrator queue depth is above 20. Events may be backing up faster than they can be processed."
    mime_type = "text/markdown"
  }

  depends_on = [google_logging_metric.orchestrator_events]
}

# Alert: Orchestrator dispatch failures
resource "google_monitoring_alert_policy" "orchestrator_dispatch_failures" {
  display_name = "Orchestrator Dispatch Failures (${var.environment})"
  combiner     = "OR"

  conditions {
    display_name = "Consecutive dispatch errors"

    condition_threshold {
      filter = <<-EOT
        resource.type = "cloud_run_revision"
        AND resource.labels.service_name = "orchestrator"
        AND metric.type = "logging.googleapis.com/user/orchestrator/events_processed"
      EOT

      duration        = "300s"
      comparison      = "COMPARISON_LT"
      threshold_value = 0

      aggregations {
        alignment_period   = "600s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.slack_webhook.id]

  alert_strategy {
    auto_close = "1800s"
  }

  documentation {
    content   = "Orchestrator has not processed any events in 10 minutes. Check for dispatch failures or connectivity issues."
    mime_type = "text/markdown"
  }

  depends_on = [google_logging_metric.orchestrator_events]
}

# Dashboard
resource "google_monitoring_dashboard" "pipeline" {
  dashboard_json = jsonencode({
    displayName = "Ticket Pipeline (${var.environment})"
    gridLayout = {
      columns = 2
      widgets = [
        {
          title = "Request Count by Service"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND metric.type = \"run.googleapis.com/request_count\""
                  aggregation = {
                    alignmentPeriod    = "60s"
                    perSeriesAligner   = "ALIGN_RATE"
                    crossSeriesReducer = "REDUCE_SUM"
                    groupByFields      = ["resource.label.service_name"]
                  }
                }
              }
            }]
          }
        },
        {
          title = "Request Latency P95"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND metric.type = \"run.googleapis.com/request_latencies\""
                  aggregation = {
                    alignmentPeriod    = "60s"
                    perSeriesAligner   = "ALIGN_PERCENTILE_95"
                    crossSeriesReducer = "REDUCE_MAX"
                    groupByFields      = ["resource.label.service_name"]
                  }
                }
              }
            }]
          }
        },
        {
          title = "Error Rate"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND metric.type = \"run.googleapis.com/request_count\" AND metric.labels.response_code_class = \"5xx\""
                  aggregation = {
                    alignmentPeriod  = "60s"
                    perSeriesAligner = "ALIGN_RATE"
                  }
                }
              }
            }]
          }
        },
        {
          title = "Pub/Sub Undelivered Messages"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"pubsub_subscription\" AND metric.type = \"pubsub.googleapis.com/subscription/num_undelivered_messages\""
                  aggregation = {
                    alignmentPeriod    = "60s"
                    perSeriesAligner   = "ALIGN_MAX"
                    crossSeriesReducer = "REDUCE_SUM"
                    groupByFields      = ["resource.label.subscription_id"]
                  }
                }
              }
            }]
          }
        },
        {
          title = "Orchestrator Events Processed"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"orchestrator\" AND metric.type = \"logging.googleapis.com/user/orchestrator/events_processed\""
                  aggregation = {
                    alignmentPeriod    = "60s"
                    perSeriesAligner   = "ALIGN_RATE"
                    crossSeriesReducer = "REDUCE_SUM"
                    groupByFields      = ["metric.label.event_type"]
                  }
                }
              }
            }]
          }
        },
        {
          title = "Orchestrator Shadow Decisions"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"orchestrator\" AND metric.type = \"logging.googleapis.com/user/orchestrator/shadow_decisions\""
                  aggregation = {
                    alignmentPeriod    = "60s"
                    perSeriesAligner   = "ALIGN_RATE"
                    crossSeriesReducer = "REDUCE_SUM"
                    groupByFields      = ["metric.label.action_type"]
                  }
                }
              }
            }]
          }
        },
        {
          title = "Orchestrator Dispatch Latency"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"orchestrator\" AND metric.type = \"logging.googleapis.com/user/orchestrator/dispatch_latency\""
                  aggregation = {
                    alignmentPeriod  = "60s"
                    perSeriesAligner = "ALIGN_PERCENTILE_95"
                  }
                }
              }
            }]
          }
        },
        {
          title = "Orchestrator Instance Count"
          xyChart = {
            dataSets = [{
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type = \"cloud_run_revision\" AND resource.labels.service_name = \"orchestrator\" AND metric.type = \"run.googleapis.com/container/instance_count\""
                  aggregation = {
                    alignmentPeriod  = "60s"
                    perSeriesAligner = "ALIGN_MAX"
                  }
                }
              }
            }]
          }
        }
      ]
    }
  })
}
