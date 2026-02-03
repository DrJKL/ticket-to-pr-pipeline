# Cloud Storage bucket for metrics persistence
resource "google_storage_bucket" "metrics" {
  name          = "ticket-pipeline-metrics-${local.env_suffix}"
  project       = var.project_id
  location      = var.region
  storage_class = "STANDARD"

  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  labels = local.labels

  soft_delete_policy {
    retention_duration_seconds = 604800 # 7 days
  }

  # Daily metrics: delete after 90 days
  lifecycle_rule {
    condition {
      age            = 90
      matches_prefix = ["daily/"]
    }
    action {
      type = "Delete"
    }
  }

  # Weekly aggregates: move to COLDLINE after 1 year
  lifecycle_rule {
    condition {
      age            = 365
      matches_prefix = ["weekly/"]
    }
    action {
      type          = "SetStorageClass"
      storage_class = "COLDLINE"
    }
  }

  # Weekly aggregates: delete after 2 years
  lifecycle_rule {
    condition {
      age            = 730
      matches_prefix = ["weekly/"]
    }
    action {
      type = "Delete"
    }
  }

  # Monthly aggregates: delete after 3 years
  lifecycle_rule {
    condition {
      age            = 1095
      matches_prefix = ["monthly/"]
    }
    action {
      type = "Delete"
    }
  }
}

output "metrics_bucket_name" {
  value       = google_storage_bucket.metrics.name
  description = "Cloud Storage bucket for metrics persistence"
}
