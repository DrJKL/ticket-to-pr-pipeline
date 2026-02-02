terraform {
  required_version = ">= 1.0"

  backend "gcs" {
    bucket = "ticket-pipeline-tfstate-ticket-pipeline"
    prefix = "terraform/state"
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 5.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.0"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  env_suffix = var.environment
  labels = {
    environment = var.environment
    project     = "ticket-to-pr-pipeline"
    managed_by  = "terraform"
  }
}
