locals {
  port          = 6432
  database_name = "amlens"
  owner_name    = "amlens_owner"
}

resource "yandex_mdb_postgresql_cluster" "main" {
  name                = var.name
  folder_id           = var.folder_id
  network_id          = var.network_id
  environment         = var.require_ha ? "PRODUCTION" : "PRESTABLE"
  security_group_ids  = [var.security_group_id]
  deletion_protection = var.deletion_protection

  config {
    version                   = var.settings.version
    backup_retain_period_days = var.settings.backup_retention_days

    resources {
      resource_preset_id = var.settings.resource_preset_id
      disk_type_id       = var.settings.disk_type_id
      disk_size          = var.settings.disk_size_gib
    }

    backup_window_start {
      hours   = var.settings.backup_hour_utc
      minutes = 0
    }
  }

  dynamic "host" {
    for_each = var.host_zones
    content {
      zone             = host.value
      subnet_id        = var.private_subnet_ids[host.value]
      assign_public_ip = false
    }
  }

  maintenance_windows {
    type = "WEEKLY"
    slot {
      day                            = var.settings.maintenance_day
      start_time                     = var.settings.maintenance_start_utc
      duration                       = "2h"
      allow_temporary_unavailability = true
    }
  }

  lifecycle {
    precondition {
      condition     = length(var.host_zones) >= (var.require_ha ? 2 : 1)
      error_message = "Use at least two distinct zones for high availability and at least one for dev."
    }
  }
}

resource "yandex_mdb_postgresql_user" "owner" {
  cluster_id          = yandex_mdb_postgresql_cluster.main.id
  name                = local.owner_name
  password_wo         = var.owner_password
  password_wo_version = var.settings.owner_password_version
}

resource "yandex_mdb_postgresql_database" "main" {
  cluster_id = yandex_mdb_postgresql_cluster.main.id
  name       = local.database_name
  owner      = yandex_mdb_postgresql_user.owner.name
}

# Connection Manager generates a separate credential for each service.
# Database CREATE for the application migrations is a separate SQL grant.
resource "yandex_mdb_postgresql_user" "service" {
  for_each = toset(["accounts_svc", "transactions_svc", "scoring_svc"])

  cluster_id        = yandex_mdb_postgresql_cluster.main.id
  name              = each.key
  generate_password = true

  permission {
    database_name = yandex_mdb_postgresql_database.main.name
  }
}
