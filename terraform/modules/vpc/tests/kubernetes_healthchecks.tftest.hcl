mock_provider "yandex" {}

variables {
  name      = "amlens-dev"
  folder_id = "replace-dev-folder-id"
  labels    = {}
  zones = {
    ru-central1-a = { public_cidr = "10.20.0.0/24", private_cidr = "10.20.16.0/24" }
    ru-central1-d = { public_cidr = "10.20.1.0/24", private_cidr = "10.20.17.0/24" }
  }
  trusted_admin_cidrs = ["10.20.17.10/32"]
  pod_cidr            = "10.96.0.0/16"
  service_cidr        = "10.112.0.0/16"
  ingress_node_port   = 30808
  edge_client_cidrs   = ["203.0.113.64/28"]
  db_port             = 6432
  worker_https_cidrs  = ["0.0.0.0/0"]
}

run "separate_kubernetes_and_alb_healthchecks" {
  command = plan

  assert {
    condition = anytrue([
      for rule in yandex_vpc_security_group.cluster.ingress :
      rule.protocol == "TCP" && rule.from_port == 0 && rule.to_port == 65535 &&
      rule.predefined_target == "loadbalancer_healthchecks"
    ])
    error_message = "The shared Kubernetes group must allow the service health-check source on TCP 0–65535."
  }

  assert {
    condition = (
      anytrue([for rule in yandex_vpc_security_group.cluster.ingress : rule.protocol == "ANY" && rule.predefined_target == "self_security_group"]) &&
      anytrue([for rule in yandex_vpc_security_group.cluster.egress : rule.protocol == "ANY" && rule.predefined_target == "self_security_group"]) &&
      anytrue([
        for rule in yandex_vpc_security_group.cluster.ingress :
        rule.protocol == "ICMP" &&
        toset(rule.v4_cidr_blocks) == toset(["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"])
      ])
    )
    error_message = "The shared group must retain master/worker self traffic and the documented ICMP prefixes."
  }

  assert {
    condition = alltrue([
      for rule in yandex_vpc_security_group.edge.ingress :
      rule.predefined_target != "loadbalancer_healthchecks" || (rule.protocol == "TCP" && rule.port == 30080)
      ]) && anytrue([
      for rule in yandex_vpc_security_group.edge.ingress :
      rule.predefined_target == "loadbalancer_healthchecks" && rule.port == 30080
    ])
    error_message = "The ALB group must retain its separate, TCP 30080 health-check rule."
  }
}

run "postgresql_ingress_excludes_functions" {
  command = plan

  assert {
    condition = alltrue([
      for rule in local.workload_rules :
      try(rule.group != "db" || rule.direction != "ingress" || !contains(rule.cidrs, "198.19.0.0/16"), true)
    ])
    error_message = "The PostgreSQL security group must have no ingress from Cloud Functions."
  }
}
