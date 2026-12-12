resource "yandex_container_registry" "main" {
  name      = var.name
  folder_id = var.folder_id
}

resource "yandex_container_registry_iam_binding" "pull" {
  registry_id = yandex_container_registry.main.id
  role        = "container-registry.images.puller"
  members     = ["serviceAccount:${var.node_service_account_id}"]
}

resource "yandex_container_registry_iam_binding" "push" {
  registry_id = yandex_container_registry.main.id
  role        = "container-registry.images.pusher"
  members     = ["serviceAccount:${var.ci_service_account_id}"]
}

resource "yandex_kubernetes_cluster" "main" {
  name                    = var.name
  folder_id               = var.folder_id
  network_id              = var.network_id
  service_account_id      = var.control_service_account_id
  node_service_account_id = var.node_service_account_id
  cluster_ipv4_ranges     = [var.pod_cidr]
  service_ipv4_range      = var.service_cidr
  network_policy_provider = "CALICO"
  release_channel         = var.release_channel

  workload_identity_federation {
    enabled = var.enable_workload_identity
  }

  master {
    version            = var.kubernetes_version
    public_ip          = false
    security_group_ids = var.cluster_security_group_ids
    etcd_cluster_size  = length(var.master_zones)

    dynamic "master_location" {
      for_each = var.master_zones
      content {
        zone      = master_location.value
        subnet_id = var.private_subnet_ids[master_location.value]
      }
    }

    maintenance_policy {
      auto_upgrade = true

      maintenance_window {
        day        = var.maintenance_day
        start_time = "01:00"
        duration   = "3h"
      }
    }

    master_logging {
      enabled                    = var.master_logging
      folder_id                  = var.folder_id
      audit_enabled              = var.master_logging
      kube_apiserver_enabled     = var.master_logging
      cluster_autoscaler_enabled = var.master_logging
    }
  }

  lifecycle {
    precondition {
      condition     = contains([1, 3], length(var.master_zones))
      error_message = "A private control plane must span one or three distinct master zones."
    }
  }
}

resource "yandex_kubernetes_cluster_iam_member" "ci_deploy" {
  cluster_id = yandex_kubernetes_cluster.main.id
  role       = "k8s.cluster-api.editor"
  member     = "serviceAccount:${var.ci_service_account_id}"
}

resource "yandex_kubernetes_node_group" "workers" {
  for_each = var.worker_zones

  cluster_id = yandex_kubernetes_cluster.main.id
  name       = "${var.name}-workers-${each.key}"
  version    = var.kubernetes_version

  workload_identity_federation {
    enabled = var.enable_workload_identity
  }

  instance_template {
    platform_id = var.worker.platform_id

    network_interface {
      nat                = false
      subnet_ids         = [var.private_subnet_ids[each.key]]
      security_group_ids = var.worker_security_group_ids
    }

    resources {
      cores         = var.worker.cores
      memory        = var.worker.memory_gib
      core_fraction = 100
    }

    boot_disk {
      type = "network-hdd"
      size = var.worker.boot_disk_gib
    }

    container_runtime {
      type = "containerd"
    }
  }

  scale_policy {
    dynamic "fixed_scale" {
      for_each = var.worker.autoscaling == null ? [var.worker.fixed_size] : []
      content {
        size = fixed_scale.value
      }
    }

    dynamic "auto_scale" {
      for_each = var.worker.autoscaling[*]
      content {
        min     = auto_scale.value.min
        max     = auto_scale.value.max
        initial = auto_scale.value.initial
      }
    }
  }

  allocation_policy {
    location {
      zone      = each.key
      subnet_id = var.private_subnet_ids[each.key]
    }
  }

  deploy_policy {
    max_expansion   = 1
    max_unavailable = 0
  }

  maintenance_policy {
    auto_upgrade = true
    auto_repair  = true

    maintenance_window {
      day        = var.maintenance_day
      start_time = "04:00"
      duration   = "3h"
    }
  }

  depends_on = [yandex_container_registry_iam_binding.pull]
}
