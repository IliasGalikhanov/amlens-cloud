output "cluster_id" { value = yandex_kubernetes_cluster.main.id }
output "cluster_name" { value = yandex_kubernetes_cluster.main.name }
output "private_endpoint" { value = yandex_kubernetes_cluster.main.master[0].internal_v4_endpoint }
output "node_group_ids" { value = { for zone, group in yandex_kubernetes_node_group.workers : zone => group.id } }
output "registry_id" { value = yandex_container_registry.main.id }
output "registry_address" { value = "cr.yandex/${yandex_container_registry.main.id}" }
output "workload_identity" {
  value = var.enable_workload_identity ? {
    issuer   = yandex_kubernetes_cluster.main.workload_identity_federation[0].issuer
    jwks_url = yandex_kubernetes_cluster.main.workload_identity_federation[0].jwks_uri
  } : null
}
output "network_id" { value = yandex_kubernetes_cluster.main.network_id }
