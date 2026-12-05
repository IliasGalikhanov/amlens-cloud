output "id" { value = yandex_alb_load_balancer.main.id }
output "ip_address" { value = yandex_vpc_address.edge.external_ipv4_address[0].address }
output "target_group_id" { value = yandex_alb_target_group.ingress.id }
output "certificate_id" { value = local.create_certificate ? yandex_cm_certificate.edge[0].id : var.settings.existing_certificate_id }
output "domain" { value = var.settings.domain }
output "node_port" { value = var.node_port }
