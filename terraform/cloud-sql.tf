resource "google_sql_database_instance" "pipeline" {
  name             = "pipeline-db-${local.env_suffix}"
  database_version = "POSTGRES_15"
  region           = var.region

  deletion_protection = var.environment == "prod" ? true : false

  settings {
    tier = var.db_tier

    ip_configuration {
      ipv4_enabled = true
    }

    backup_configuration {
      enabled                        = var.environment == "prod" ? true : false
      point_in_time_recovery_enabled = var.environment == "prod" ? true : false
    }

    database_flags {
      name  = "max_connections"
      value = "100"
    }

    user_labels = local.labels
  }
}

resource "google_sql_database" "pipeline" {
  name     = "pipeline"
  instance = google_sql_database_instance.pipeline.name
}

resource "random_password" "db_password" {
  length  = 32
  special = false
}

resource "google_sql_user" "pipeline" {
  name     = "pipeline"
  instance = google_sql_database_instance.pipeline.name
  password = random_password.db_password.result
}
