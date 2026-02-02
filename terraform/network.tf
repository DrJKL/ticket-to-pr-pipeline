resource "google_compute_network" "main" {
  name                    = "pipeline-network-${local.env_suffix}"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "main" {
  name          = "pipeline-subnet-${local.env_suffix}"
  ip_cidr_range = "10.0.0.0/24"
  region        = var.region
  network       = google_compute_network.main.id

  private_ip_google_access = true
}

resource "google_vpc_access_connector" "connector" {
  name          = "pipeline-connector-${local.env_suffix}"
  region        = var.region
  ip_cidr_range = "10.8.0.0/28"
  network       = google_compute_network.main.name

  min_instances = 2
  max_instances = 3
}

resource "google_compute_global_address" "private_ip" {
  name          = "pipeline-private-ip-${local.env_suffix}"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 16
  network       = google_compute_network.main.id
}

resource "google_service_networking_connection" "private_vpc" {
  network                 = google_compute_network.main.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_ip.name]
}

resource "google_redis_instance" "cache" {
  name           = "pipeline-cache-${local.env_suffix}"
  tier           = "BASIC"
  memory_size_gb = 1
  region         = var.region

  authorized_network = google_compute_network.main.id

  redis_version = "REDIS_7_0"
  display_name  = "Pipeline Cache"

  labels = local.labels

  depends_on = [google_service_networking_connection.private_vpc]
}
