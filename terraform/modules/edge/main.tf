locals {
  create_certificate = var.settings.existing_certificate_id == null
}

resource "yandex_vpc_address" "edge" {
  name                = var.name
  folder_id           = var.folder_id
  deletion_protection = var.production

  external_ipv4_address {
    zone_id = sort(tolist(var.zones))[0]
  }
}

resource "yandex_cm_certificate" "edge" {
  count = local.create_certificate ? 1 : 0

  name                = var.name
  folder_id           = var.folder_id
  domains             = [var.settings.domain]
  deletion_protection = var.production

  managed {
    challenge_type  = "DNS_CNAME"
    challenge_count = 1
  }
}

resource "yandex_dns_recordset" "challenge" {
  count = local.create_certificate ? 1 : 0

  zone_id = var.settings.dns_zone_id
  name    = yandex_cm_certificate.edge[0].challenges[0].dns_name
  type    = yandex_cm_certificate.edge[0].challenges[0].dns_type
  data    = [yandex_cm_certificate.edge[0].challenges[0].dns_value]
  ttl     = 300
}

data "yandex_cm_certificate" "validated" {
  count = local.create_certificate ? 1 : 0

  certificate_id  = yandex_cm_certificate.edge[0].id
  wait_validation = true

  depends_on = [yandex_dns_recordset.challenge]
}

resource "yandex_dns_recordset" "edge" {
  count = var.settings.dns_zone_id == null ? 0 : 1

  zone_id = var.settings.dns_zone_id
  name    = "${var.settings.domain}."
  type    = "A"
  ttl     = 300
  data    = [yandex_vpc_address.edge.external_ipv4_address[0].address]
}

resource "yandex_alb_target_group" "ingress" {
  name      = var.name
  folder_id = var.folder_id

  lifecycle {
    # Gwin Service attachment owns the target list as Kubernetes nodes change.
    ignore_changes = [target]
  }
}

resource "yandex_alb_backend_group" "ingress" {
  name      = var.name
  folder_id = var.folder_id

  http_backend {
    name             = "caddy"
    port             = var.node_port
    weight           = 1
    target_group_ids = [yandex_alb_target_group.ingress.id]

    healthcheck {
      timeout             = "2s"
      interval            = "5s"
      healthy_threshold   = 2
      unhealthy_threshold = 3

      http_healthcheck {
        path = "/api/health"
        host = var.settings.domain
      }
    }
  }
}

resource "yandex_alb_http_router" "main" {
  name      = var.name
  folder_id = var.folder_id
}

resource "yandex_alb_virtual_host" "main" {
  http_router_id = yandex_alb_http_router.main.id
  name           = "amlens"
  authority      = [var.settings.domain]

  route {
    name = "frontend-and-api"
    http_route {
      http_route_action {
        backend_group_id = yandex_alb_backend_group.ingress.id
        timeout          = "${var.settings.request_timeout_seconds}s"
      }
    }
  }
}

resource "yandex_alb_load_balancer" "main" {
  name               = var.name
  folder_id          = var.folder_id
  network_id         = var.network_id
  security_group_ids = [var.security_group_id]

  allocation_policy {
    dynamic "location" {
      for_each = var.zones
      content {
        zone_id   = location.value
        subnet_id = var.public_subnet_ids[location.value]
      }
    }
  }

  auto_scale_policy {
    min_zone_size = 2
  }

  listener {
    name = "http-redirect"
    endpoint {
      ports = [80]
      address {
        external_ipv4_address {
          address = yandex_vpc_address.edge.external_ipv4_address[0].address
        }
      }
    }
    http {
      redirects {
        http_to_https = true
      }
    }
  }

  listener {
    name = "https"
    endpoint {
      ports = [443]
      address {
        external_ipv4_address {
          address = yandex_vpc_address.edge.external_ipv4_address[0].address
        }
      }
    }
    tls {
      default_handler {
        certificate_ids = [
          local.create_certificate ? data.yandex_cm_certificate.validated[0].id : var.settings.existing_certificate_id
        ]
        http_handler {
          http_router_id = yandex_alb_http_router.main.id
        }
      }
    }
  }

  log_options {
    disable = !var.enable_access_logs
  }

  lifecycle {
    precondition {
      condition = var.settings.allow_public_access || alltrue([
        for cidr in var.settings.client_cidrs : try(tonumber(split("/", cidr)[1]) >= 8, false)
      ])
      error_message = "Public ingress or client ranges broader than /8 require explicit opt-in after the workload is approved for public exposure."
    }
  }

  depends_on = [yandex_alb_virtual_host.main]
}
