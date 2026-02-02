resource "google_cloud_scheduler_job" "pr_check" {
  name        = "pr-check-scheduler-${local.env_suffix}"
  description = "Triggers PR check requests every 4 hours"
  schedule    = "0 */4 * * *"
  time_zone   = "UTC"
  region      = var.region

  pubsub_target {
    topic_name = google_pubsub_topic.pr_check_requests.id
    data       = base64encode("{\"action\": \"check_all_prs\"}")
  }

  retry_config {
    retry_count = 3
  }
}
