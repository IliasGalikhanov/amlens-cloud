locals {
  accounts = toset(["k8s-control", "k8s-nodes", "ci", "gwin", "receipts", "trigger", "upload-signer"])

  folder_roles = {
    k8s_control = { account = "k8s-control", role = "k8s.clusters.agent", enabled = true }
    ci_access   = { account = "ci", role = "k8s.viewer", enabled = true }
    gwin_alb    = { account = "gwin", role = "alb.editor", enabled = var.enable_edge }
    gwin_nodes  = { account = "gwin", role = "compute.viewer", enabled = var.enable_edge }
    gwin_vpc    = { account = "gwin", role = "vpc.viewer", enabled = var.enable_edge }
    k8s_logs    = { account = "k8s-control", role = "logging.writer", enabled = var.enable_k8s_logging }
    vision      = { account = "receipts", role = "ai.vision.user", enabled = var.enable_vision }
  }
}

resource "yandex_iam_service_account" "component" {
  for_each = local.accounts

  name      = "${var.name}-${each.key}"
  folder_id = var.folder_id
}

resource "yandex_resourcemanager_folder_iam_member" "component" {
  for_each = { for key, grant in local.folder_roles : key => grant if grant.enabled }

  folder_id = var.folder_id
  role      = each.value.role
  member    = "serviceAccount:${yandex_iam_service_account.component[each.value.account].id}"
}
