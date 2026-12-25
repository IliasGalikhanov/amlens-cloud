mock_provider "yandex" {}

variables {
  name                = "test"
  folder_id           = "test-folder"
  network_id          = "test-network"
  security_group_id   = "test-group"
  private_subnet_ids  = { ru-central1-d = "test-subnet" }
  host_zones          = ["ru-central1-d"]
  require_ha          = false
  deletion_protection = false
  owner_password      = "synthetic-offline-test-input"
  settings = {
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
}

run "service_logins" {
  command = plan
  assert {
    condition = (
      toset(keys(yandex_mdb_postgresql_user.service)) == toset(["accounts_svc", "transactions_svc", "scoring_svc"]) &&
      yandex_mdb_postgresql_database.main.owner == "amlens_owner" &&
      alltrue([for name, user in yandex_mdb_postgresql_user.service :
        user.name == name && user.generate_password && one(user.permission).database_name == "amlens"
      ])
    )
    error_message = "Each service needs its own generated login for amlens, separate from the owner."
  }
}
