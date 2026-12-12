module "amlens" {
  source = "../../modules/environment"

  production                 = false
  name                       = var.name
  network_labels             = var.network_labels
  folder_id                  = var.folder_id
  zones                      = var.zones
  placement                  = var.placement
  trusted_admin_cidrs        = var.trusted_admin_cidrs
  worker_https_cidrs         = var.worker_https_cidrs
  pod_cidr                   = var.pod_cidr
  service_cidr               = var.service_cidr
  release_channel            = var.release_channel
  kubernetes_version         = var.kubernetes_version
  ingress_node_port          = var.ingress_node_port
  worker                     = var.worker
  database                   = var.database
  pg_owner_password          = var.pg_owner_password
  bucket_names               = var.bucket_names
  retention_days             = var.retention_days
  cors_origins               = var.cors_origins
  enable_legacy_service_logs = var.enable_legacy_service_logs
  edge                       = var.edge
  receipts                   = var.receipts
}
