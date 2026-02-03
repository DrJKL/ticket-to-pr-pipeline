resource "google_pubsub_topic" "pr_check_requests" {
  name   = "pr-check-requests-${local.env_suffix}"
  labels = local.labels
}

resource "google_pubsub_topic" "notion_sync_requests" {
  name   = "notion-sync-requests-${local.env_suffix}"
  labels = local.labels
}

resource "google_pubsub_topic" "dead_letter_queue" {
  name   = "dead-letter-queue-${local.env_suffix}"
  labels = local.labels
}

resource "google_pubsub_subscription" "pr_check_requests" {
  name  = "pr-check-requests-sub-${local.env_suffix}"
  topic = google_pubsub_topic.pr_check_requests.id

  ack_deadline_seconds = 60

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.pr_checker.uri}/"

    oidc_token {
      service_account_email = google_service_account.pr_checker.email
    }
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter_queue.id
    max_delivery_attempts = 5
  }

  labels = local.labels
}

resource "google_pubsub_subscription" "notion_sync_requests" {
  name  = "notion-sync-requests-sub-${local.env_suffix}"
  topic = google_pubsub_topic.notion_sync_requests.id

  ack_deadline_seconds = 60

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.notion_sync.uri}/"

    oidc_token {
      service_account_email = google_service_account.notion_sync.email
    }
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter_queue.id
    max_delivery_attempts = 5
  }

  labels = local.labels
}

resource "google_pubsub_subscription" "dead_letter_queue" {
  name  = "dead-letter-queue-sub-${local.env_suffix}"
  topic = google_pubsub_topic.dead_letter_queue.id

  ack_deadline_seconds = 60

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.retry_worker.uri}/"

    oidc_token {
      service_account_email = google_service_account.retry_worker.email
    }
  }

  labels = local.labels
}

resource "google_pubsub_topic" "outbox_publisher_trigger" {
  name   = "outbox-publisher-trigger-${local.env_suffix}"
  labels = local.labels
}

resource "google_pubsub_subscription" "outbox_publisher_trigger" {
  name  = "outbox-publisher-trigger-sub-${local.env_suffix}"
  topic = google_pubsub_topic.outbox_publisher_trigger.id

  ack_deadline_seconds = 30

  push_config {
    push_endpoint = "${google_cloud_run_v2_service.pr_checker.uri}/publish-outbox"

    oidc_token {
      service_account_email = google_service_account.pr_checker.email
    }
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "60s"
  }

  labels = local.labels
}
