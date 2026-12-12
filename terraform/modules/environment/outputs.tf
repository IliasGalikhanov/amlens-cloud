output "kubernetes" {
  value = {
    folder_id        = var.folder_id
    cluster_id       = module.k8s.cluster_id
    cluster_name     = module.k8s.cluster_name
    private_endpoint = module.k8s.private_endpoint
    node_group_ids   = module.k8s.node_group_ids
    connect_command  = "yc managed-kubernetes cluster get-credentials --id ${module.k8s.cluster_id} --internal"
  }
}
output "registry" {
  value = {
    id      = module.k8s.registry_id
    address = module.k8s.registry_address
  }
}
output "accounts" { value = module.iam.ids }
output "network" {
  value = {
    id                         = module.vpc.network_id
    nat_gateway_id             = module.vpc.nat_gateway_id
    public_subnets             = module.vpc.public_subnet_ids
    private_subnets            = module.vpc.private_subnet_ids
    alb_security_group_id      = module.vpc.alb_security_group_id
    cluster_security_group_ids = module.vpc.cluster_security_group_ids
    worker_security_group_ids  = module.vpc.worker_security_group_ids
    database_security_group_id = module.vpc.database_security_group_id
  }
}
output "postgresql" {
  value = {
    cluster_id = module.db.id
    host       = module.db.hostname
    port       = module.db.port
    database   = module.db.database
    owner      = module.db.owner
  }
}
output "buckets" { value = module.storage.bucket_names }
output "edge" {
  value = var.edge == null ? null : {
    alb_id          = module.edge[0].id
    address         = module.edge[0].ip_address
    domain          = module.edge[0].domain
    certificate_id  = module.edge[0].certificate_id
    target_group_id = module.edge[0].target_group_id
    node_port       = module.edge[0].node_port
  }
}
output "receipt_pipeline" {
  value = var.receipts == null ? null : {
    function_id = module.receipts[0].function_id
    trigger_id  = module.receipts[0].trigger_id
  }
}
