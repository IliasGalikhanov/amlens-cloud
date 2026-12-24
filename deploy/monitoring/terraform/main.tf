# One dashboard for the defense demo: Kubernetes nodes and pods, load balancer
# RPS and 5xx, PostgreSQL. It opens in Monium (monium.yandex.cloud), which
# replaced Yandex Monitoring; the provider resource kept its old name. All
# queries use metrics that Yandex Cloud collects by itself, no agent needed.
locals {
  f   = "folderId=\"${var.folder_id}\""
  k8s = "${local.f}, service=\"managed-kubernetes\", cluster_id=\"${var.k8s_cluster_id}\""
  alb = "${local.f}, service=\"application-load-balancer\", load_balancer=\"${var.alb_id}\""
  pg  = "${local.f}, service=\"managed-postgresql\", resource_id=\"${var.postgresql_cluster_id}\""

  # title, query list, unit, position (x, y)
  charts = [
    {
      id      = "node_cpu"
      title   = "K8s nodes: CPU, %"
      queries = ["\"cpu_usage\"{${local.f}, service=\"compute\", resource_type=\"vm\"}"]
      unit    = "UNIT_PERCENT"
      x       = 0
      y       = 1
    },
    {
      id    = "node_memory"
      title = "K8s nodes: memory working set / allocatable"
      queries = [
        "\"node.memory.working_set_bytes\"{${local.k8s}}",
        "\"node.memory.allocatable_bytes\"{${local.k8s}}",
      ]
      unit = "UNIT_BYTES_SI"
      x    = 12
      y    = 1
    },
    {
      id      = "rps"
      title   = "Load balancer: requests per second by code"
      queries = ["series_sum(\"code\", \"load_balancer.requests_count_per_second\"{${local.alb}})"]
      unit    = "UNIT_REQUESTS_PER_SECOND"
      x       = 0
      y       = 9
    },
    {
      id    = "errors_5xx"
      title = "Load balancer: HTTP 5xx, % of requests"
      queries = [
        "100 * series_sum(\"load_balancer.requests_count_per_second\"{${local.alb}, code=\"5*\"}) / series_sum(\"load_balancer.requests_count_per_second\"{${local.alb}, code=\"total\"})",
      ]
      unit = "UNIT_PERCENT"
      x    = 12
      y    = 9
    },
    {
      id      = "pod_cpu"
      title   = "Pods: CPU of requests, % (HPA target 60 %)"
      queries = ["100 * \"container.cpu.request_utilization\"{${local.k8s}, namespace=\"${var.k8s_namespace}\", container=\"app\"}"]
      unit    = "UNIT_PERCENT"
      x       = 0
      y       = 17
    },
    {
      id      = "pod_memory"
      title   = "Pods: memory working set"
      queries = ["\"container.memory.working_set_bytes\"{${local.k8s}, namespace=\"${var.k8s_namespace}\", container=\"app\"}"]
      unit    = "UNIT_BYTES_SI"
      x       = 12
      y       = 17
    },
    {
      id    = "pg_connections"
      title = "PostgreSQL: active / total connections"
      queries = [
        "\"postgres_conn_active\"{${local.pg}}",
        "\"postgres_total_connections\"{${local.pg}}",
      ]
      unit = "UNIT_COUNT"
      x    = 0
      y    = 25
    },
    {
      id    = "pg_cpu_lag"
      title = "PostgreSQL: CPU user %, replication lag s"
      queries = [
        "\"cpu.user\"{${local.pg}}",
        "\"postgres-replication_lag\"{${local.pg}}",
      ]
      unit = "UNIT_NONE"
      x    = 12
      y    = 25
    },
  ]
}

resource "yandex_monitoring_dashboard" "antifraud" {
  name        = "${var.name}-overview"
  folder_id   = var.folder_id
  title       = "Antifraud: K8s, ALB, PostgreSQL"
  description = "CPU/RAM of K8s nodes, RPS and 5xx, pods vs HPA, database. Managed by deploy/monitoring/terraform."
  labels = {
    app = var.name
  }

  widgets {
    title {
      text = "Antifraud platform overview"
      size = "TITLE_SIZE_L"
    }
    position {
      x = 0
      y = 0
      w = 24
      h = 1
    }
  }

  dynamic "widgets" {
    for_each = local.charts
    content {
      chart {
        chart_id       = widgets.value.id
        title          = widgets.value.title
        display_legend = true
        freeze         = "FREEZE_DURATION_HOUR"

        # One queries block holds all targets of the chart.
        queries {
          dynamic "target" {
            for_each = widgets.value.queries
            content {
              query     = target.value
              text_mode = true
              hidden    = false
            }
          }
          downsampling {
            gap_filling      = "GAP_FILLING_NULL"
            grid_aggregation = "GRID_AGGREGATION_AVG"
            max_points       = 300
          }
        }

        visualization_settings {
          type        = "VISUALIZATION_TYPE_LINE"
          aggregation = "SERIES_AGGREGATION_AVG"
          interpolate = "INTERPOLATE_LINEAR"
          yaxis_settings {
            left {
              unit_format = widgets.value.unit
            }
          }
        }
      }
      position {
        x = widgets.value.x
        y = widgets.value.y
        w = 12
        h = 8
      }
    }
  }
}
