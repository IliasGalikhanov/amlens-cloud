output "id" { value = yandex_mdb_postgresql_cluster.main.id }
output "hostname" { value = "c-${yandex_mdb_postgresql_cluster.main.id}.rw.mdb.yandexcloud.net" }
output "port" { value = local.port }
output "database" { value = yandex_mdb_postgresql_database.main.name }
output "owner" { value = yandex_mdb_postgresql_user.owner.name }
