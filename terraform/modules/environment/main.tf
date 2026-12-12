locals {
  enable_receipts = var.receipts != null
  maintenance_day = var.production ? "sunday" : "wednesday"
  database_port   = 6432

  # Russia region inventory reviewed on 2026-12-07. Functions requires every zone.
  receipt_vpc_zones = toset(["ru-central1-a", "ru-central1-b", "ru-central1-d", "ru-central1-e", "ru-central1-f"])
}

resource "terraform_data" "placement" {
  lifecycle {
    precondition {
      condition = length(setsubtract(setunion(
        var.placement.masters, var.placement.workers, var.placement.database,
        var.placement.alb
      ), toset(keys(var.zones)))) == 0
      error_message = "Every selected service zone must have a public and private subnet."
    }
    precondition {
      condition = var.production ? (
        length(var.placement.masters) == 3 && length(var.placement.workers) >= 3 &&
        length(var.placement.database) >= 2 && length(var.placement.alb) >= 2
        ) : (
        length(var.placement.masters) == 1 && length(var.placement.workers) >= 1 &&
        length(var.placement.database) >= 1 && length(var.placement.alb) >= 2
      )
      error_message = "Prod requires 3 master zones, at least 3 worker zones, 2 database zones and 2 ALB zones. Dev requires 1 master, at least 1 worker and database zone, and 2 ALB zones."
    }
  }
}

module "vpc" {
  source = "../vpc"

  name                = var.name
  labels              = var.network_labels
  folder_id           = var.folder_id
  zones               = var.zones
  trusted_admin_cidrs = var.trusted_admin_cidrs
  pod_cidr            = var.pod_cidr
  service_cidr        = var.service_cidr
  ingress_node_port   = var.ingress_node_port
  edge_client_cidrs   = var.edge == null ? [] : var.edge.client_cidrs
  worker_https_cidrs  = var.worker_https_cidrs
  db_port             = local.database_port
  enable_receipts     = local.enable_receipts

  depends_on = [terraform_data.placement]
}

module "iam" {
  source = "../iam"

  name               = var.name
  folder_id          = var.folder_id
  enable_vision      = local.enable_receipts ? var.receipts.use_vision : false
  enable_k8s_logging = var.enable_legacy_service_logs
  enable_edge        = var.edge != null
}

module "k8s" {
  source = "../k8s"

  name                       = var.name
  folder_id                  = var.folder_id
  network_id                 = module.vpc.network_id
  private_subnet_ids         = module.vpc.private_subnet_ids
  cluster_security_group_ids = module.vpc.cluster_security_group_ids
  worker_security_group_ids  = module.vpc.worker_security_group_ids
  control_service_account_id = module.iam.ids["k8s-control"]
  node_service_account_id    = module.iam.ids["k8s-nodes"]
  ci_service_account_id      = module.iam.ids["ci"]
  master_zones               = var.placement.masters
  worker_zones               = var.placement.workers
  pod_cidr                   = var.pod_cidr
  service_cidr               = var.service_cidr
  release_channel            = var.release_channel
  kubernetes_version         = var.kubernetes_version
  worker                     = var.worker
  maintenance_day            = local.maintenance_day
  master_logging             = var.enable_legacy_service_logs
  enable_workload_identity   = true
}

module "db" {
  source = "../db"

  name                = var.name
  folder_id           = var.folder_id
  network_id          = module.vpc.network_id
  security_group_id   = module.vpc.database_security_group_id
  private_subnet_ids  = module.vpc.private_subnet_ids
  host_zones          = var.placement.database
  require_ha          = var.production
  deletion_protection = var.production
  settings            = var.database
  owner_password      = var.pg_owner_password
}

module "storage" {
  source = "../storage"

  name            = var.name
  folder_id       = var.folder_id
  bucket_names    = var.bucket_names
  retention_days  = var.retention_days
  versioning      = var.production
  protect_keys    = var.production
  cors_origins    = var.cors_origins
  signer_id       = module.iam.ids["upload-signer"]
  function_id     = module.iam.ids["receipts"]
  enable_receipts = local.enable_receipts
}

module "edge" {
  source = "../edge"
  count  = var.edge == null ? 0 : 1

  name               = var.name
  folder_id          = var.folder_id
  network_id         = module.vpc.network_id
  security_group_id  = module.vpc.alb_security_group_id
  public_subnet_ids  = module.vpc.public_subnet_ids
  zones              = var.placement.alb
  node_port          = var.ingress_node_port
  production         = var.production
  enable_access_logs = var.enable_legacy_service_logs
  settings           = var.edge
}

module "receipts" {
  source = "../receipts"
  count  = local.enable_receipts ? 1 : 0

  name                        = "${var.name}-receipts"
  folder_id                   = var.folder_id
  network_id                  = module.vpc.network_id
  function_service_account_id = module.iam.ids["receipts"]
  trigger_service_account_id  = module.iam.ids["trigger"]
  bucket_names                = module.storage.bucket_names
  pg_host                     = module.db.hostname
  pg_port                     = module.db.port
  pg_database                 = module.db.database
  enable_execution_logs       = var.enable_legacy_service_logs
  settings                    = var.receipts

  # Cloud Functions requires an IP-bearing VPC resource. Provision the private
  # PostgreSQL cluster and its mandatory host before attaching the function.
  depends_on = [module.db]
}

resource "yandex_iam_workload_identity_oidc_federation" "gwin" {
  count = var.edge == null ? 0 : 1

  name      = "${var.name}-gwin"
  folder_id = var.folder_id
  issuer    = module.k8s.workload_identity.issuer
  audiences = [module.k8s.workload_identity.issuer]
  jwks_url  = module.k8s.workload_identity.jwks_url
}

resource "yandex_iam_workload_identity_federated_credential" "gwin" {
  count = var.edge == null ? 0 : 1

  federation_id       = yandex_iam_workload_identity_oidc_federation.gwin[0].id
  service_account_id  = module.iam.ids["gwin"]
  external_subject_id = "system:serviceaccount:gwin:gwin"
}
