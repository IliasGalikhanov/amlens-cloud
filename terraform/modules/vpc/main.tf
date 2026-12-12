resource "yandex_vpc_network" "main" {
  name      = var.name
  folder_id = var.folder_id
  labels    = merge(var.labels, { managed-by = "terraform", project = "amlens" })
}

resource "yandex_vpc_gateway" "nat" {
  name      = "${var.name}-nat"
  folder_id = var.folder_id

  shared_egress_gateway {}
}

resource "yandex_vpc_route_table" "private" {
  name       = "${var.name}-private"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id

  static_route {
    destination_prefix = "0.0.0.0/0"
    gateway_id         = yandex_vpc_gateway.nat.id
  }
}

resource "yandex_vpc_subnet" "public" {
  for_each = var.zones

  name           = "${var.name}-edge-${each.key}"
  folder_id      = var.folder_id
  zone           = each.key
  network_id     = yandex_vpc_network.main.id
  v4_cidr_blocks = [each.value.public_cidr]
}

resource "yandex_vpc_subnet" "private" {
  for_each = var.zones

  name           = "${var.name}-workload-${each.key}"
  folder_id      = var.folder_id
  zone           = each.key
  network_id     = yandex_vpc_network.main.id
  route_table_id = yandex_vpc_route_table.private.id
  v4_cidr_blocks = [each.value.private_cidr]
}

locals {
  edge_cidrs    = [for zone in values(var.zones) : zone.public_cidr]
  private_cidrs = [for zone in values(var.zones) : zone.private_cidr]
  resolver_ips  = [for cidr in local.private_cidrs : "${cidrhost(cidr, 2)}/32"]
}

resource "yandex_vpc_security_group" "edge" {
  name       = "${var.name}-alb"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id

  dynamic "ingress" {
    for_each = length(var.edge_client_cidrs) > 0 ? toset([80, 443]) : toset([])
    content {
      protocol       = "TCP"
      port           = ingress.value
      v4_cidr_blocks = var.edge_client_cidrs
    }
  }

  ingress {
    description       = "Yandex ALB node health checks"
    protocol          = "TCP"
    port              = 30080
    predefined_target = "loadbalancer_healthchecks"
  }

  egress {
    description    = "Ingress NodePort and application health probes"
    protocol       = "TCP"
    port           = var.ingress_node_port
    v4_cidr_blocks = local.private_cidrs
  }
}

resource "yandex_vpc_security_group" "cluster" {
  name       = "${var.name}-k8s-system"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id

  ingress {
    description       = "Managed Kubernetes network load balancer health checks"
    protocol          = "TCP"
    from_port         = 0
    to_port           = 65535
    predefined_target = "loadbalancer_healthchecks"
  }

  ingress {
    description       = "Managed control plane and node systems"
    protocol          = "ANY"
    predefined_target = "self_security_group"
  }

  egress {
    description       = "Managed control plane and node systems"
    protocol          = "ANY"
    predefined_target = "self_security_group"
  }

  ingress {
    description    = "Pod and service traffic for Calico"
    protocol       = "ANY"
    v4_cidr_blocks = [var.pod_cidr, var.service_cidr]
  }

  egress {
    description    = "Pod and service traffic for Calico"
    protocol       = "ANY"
    v4_cidr_blocks = [var.pod_cidr, var.service_cidr]
  }

  ingress {
    description    = "Yandex Kubernetes node diagnostics"
    protocol       = "ICMP"
    v4_cidr_blocks = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]
  }

  dynamic "egress" {
    for_each = toset(["TCP", "UDP"])
    content {
      description    = "VPC DNS"
      protocol       = egress.value
      port           = 53
      v4_cidr_blocks = local.resolver_ips
    }
  }
}

resource "yandex_vpc_security_group" "admin" {
  name       = "${var.name}-k8s-admin"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id

  dynamic "ingress" {
    for_each = length(var.trusted_admin_cidrs) > 0 ? toset([443, 6443]) : toset([])
    content {
      description    = "Private Kubernetes API from trusted routed networks"
      protocol       = "TCP"
      port           = ingress.value
      v4_cidr_blocks = var.trusted_admin_cidrs
    }
  }
}

resource "yandex_vpc_security_group" "workers" {
  name       = "${var.name}-k8s-workers"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id
}

resource "yandex_vpc_security_group" "db" {
  name       = "${var.name}-postgres"
  folder_id  = var.folder_id
  network_id = yandex_vpc_network.main.id
}

locals {
  workload_rules = merge({
    edge_to_workers = {
      group = "workers", direction = "ingress", protocol = "TCP", port = var.ingress_node_port
      cidrs = local.edge_cidrs
    }
    workers_https = {
      group = "workers", direction = "egress", protocol = "TCP", port = 443
      cidrs = var.worker_https_cidrs
    }
    workers_metadata = {
      group = "workers", direction = "egress", protocol = "TCP", port = 80
      cidrs = ["169.254.169.254/32"]
    }
    workers_to_db = {
      group = "workers", direction = "egress", protocol = "TCP", port = var.db_port
      peer  = "db"
    }
    db_from_workers = {
      group = "db", direction = "ingress", protocol = "TCP", port = var.db_port
      peer  = "workers"
    }
    db_replication_ingress = {
      group = "db", direction = "ingress", protocol = "ANY", predefined = "self_security_group"
    }
    db_replication_egress = {
      group = "db", direction = "egress", protocol = "ANY", predefined = "self_security_group"
    }
    db_dns_tcp = {
      group = "db", direction = "egress", protocol = "TCP", port = 53
      cidrs = local.resolver_ips
    }
    db_dns_udp = {
      group = "db", direction = "egress", protocol = "UDP", port = 53
      cidrs = local.resolver_ips
    }
    }, var.enable_receipts ? {
    db_from_functions = {
      group = "db", direction = "ingress", protocol = "TCP", port = var.db_port
      cidrs = ["198.19.0.0/16"]
    }
  } : {})

  workload_groups = {
    workers = yandex_vpc_security_group.workers.id
    db      = yandex_vpc_security_group.db.id
  }
}

resource "yandex_vpc_security_group_rule" "workload" {
  for_each = local.workload_rules

  security_group_binding = local.workload_groups[each.value.group]
  direction              = each.value.direction
  description            = replace(each.key, "_", " ")
  protocol               = each.value.protocol
  port                   = try(each.value.port, null)
  v4_cidr_blocks         = try(each.value.cidrs, null)
  predefined_target      = try(each.value.predefined, null)
  security_group_id      = try(local.workload_groups[each.value.peer], null)
}
