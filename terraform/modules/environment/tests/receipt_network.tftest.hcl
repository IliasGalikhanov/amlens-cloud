mock_provider "yandex" {}

variables {
  production = false
  name       = "amlens-dev"
  folder_id  = "replace-dev-folder-id"
  zones = {
    ru-central1-a = { public_cidr = "10.20.0.0/24", private_cidr = "10.20.16.0/24" }
    ru-central1-d = { public_cidr = "10.20.1.0/24", private_cidr = "10.20.17.0/24" }
  }
  placement = {
    masters  = ["ru-central1-d"]
    workers  = ["ru-central1-d"]
    database = ["ru-central1-d"]
    alb      = ["ru-central1-a", "ru-central1-d"]
  }
  pod_cidr     = "10.96.0.0/16"
  service_cidr = "10.112.0.0/16"
  worker = {
    platform_id   = "standard-v3"
    cores         = 2
    memory_gib    = 4
    boot_disk_gib = 32
    fixed_size    = 1
  }
  database = {
    version                = "17"
    resource_preset_id     = "b2.medium"
    disk_type_id           = "network-ssd"
    disk_size_gib          = 10
    backup_retention_days  = 7
    backup_hour_utc        = 0
    maintenance_day        = "WED"
    maintenance_start_utc  = "03:00:00"
    owner_password_version = 1
  }
  pg_owner_password = "synthetic-offline-test-input"
  bucket_names = {
    raw       = "amlens-mock-raw-uploads"
    processed = "amlens-mock-processed-data"
  }
  retention_days = { raw = 7, processed = 60, versions = 7 }
  edge = {
    domain                  = "dev.example.test"
    client_cidrs            = ["203.0.113.64/28"]
    existing_certificate_id = "fqc12345678901234567"
  }
  receipts = {
    memory_mb       = 256
    timeout_seconds = 30
    object_package = {
      bucket = "offline-placeholder-package"
      key    = "offline/immutable.zip"
      sha256 = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
    }
    extra_environment = { TRANSACTIONS_URL = "https://transactions.example.test" }
    jwt_secret = {
      id         = "e6q12345678901234567"
      version_id = "e6q22345678901234567"
    }
    attach_to_vpc         = true
    dead_letter_queue_arn = "yrn:yc:ymq:ru-central1:replace-dev-folder-id:receipt-failures"
  }
}

run "two_zone_baseline_without_receipts" {
  command = plan

  variables {
    edge     = null
    receipts = null
  }

  assert {
    condition     = output.receipt_pipeline == null && length(output.network.private_subnets) == 2
    error_message = "The two-zone dev baseline must still work with receipts disabled."
  }
}

run "reject_previous_two_zone_receipt_plan" {
  command         = plan
  expect_failures = [var.zones]
}

run "reject_missing_required_zone_at_full_count" {
  command = plan

  variables {
    zones = merge(var.zones, {
      ru-central1-b = { public_cidr = "10.20.2.0/24", private_cidr = "10.20.18.0/24" }
      ru-central1-e = { public_cidr = "10.20.3.0/24", private_cidr = "10.20.19.0/24" }
      ru-central1-c = { public_cidr = "10.20.4.0/24", private_cidr = "10.20.20.0/24" }
    })
  }

  expect_failures = [var.zones]
}

run "accept_all_required_zones" {
  command = plan

  variables {
    zones = merge(var.zones, {
      ru-central1-b = { public_cidr = "10.20.2.0/24", private_cidr = "10.20.18.0/24" }
      ru-central1-e = { public_cidr = "10.20.3.0/24", private_cidr = "10.20.19.0/24" }
      ru-central1-f = { public_cidr = "10.20.4.0/24", private_cidr = "10.20.20.0/24" }
    })
  }

  assert {
    condition     = length(output.network.private_subnets) == 5 && output.receipt_pipeline != null && output.edge.node_port == 30084
    error_message = "A full set of subnet zones must allow the dev receipt and edge plan."
  }
}

run "accept_two_zone_plan_with_public_callback" {
  command = plan

  variables {
    receipts = merge(var.receipts, { attach_to_vpc = false })
  }

  assert {
    condition     = output.receipt_pipeline != null && length(output.network.private_subnets) == 2
    error_message = "A public callback must work without adding user VPC subnets to the dev baseline."
  }
}
