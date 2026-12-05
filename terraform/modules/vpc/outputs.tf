output "network_id" { value = yandex_vpc_network.main.id }
output "nat_gateway_id" { value = yandex_vpc_gateway.nat.id }
output "public_subnet_ids" { value = { for zone, subnet in yandex_vpc_subnet.public : zone => subnet.id } }
output "private_subnet_ids" { value = { for zone, subnet in yandex_vpc_subnet.private : zone => subnet.id } }
output "cluster_security_group_ids" { value = [yandex_vpc_security_group.cluster.id, yandex_vpc_security_group.admin.id] }
output "worker_security_group_ids" {
  value      = [yandex_vpc_security_group.cluster.id, yandex_vpc_security_group.workers.id]
  depends_on = [yandex_vpc_security_group_rule.workload]
}
output "database_security_group_id" {
  value      = yandex_vpc_security_group.db.id
  depends_on = [yandex_vpc_security_group_rule.workload]
}
output "alb_security_group_id" { value = yandex_vpc_security_group.edge.id }
