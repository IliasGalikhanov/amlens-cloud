variable "folder_id" {
  description = "Folder with the cluster, database and load balancer (Terraform output of the main stack)."
  type        = string
}

variable "name" {
  description = "Prefix for monitoring resources."
  type        = string
  default     = "antifraud"
}

variable "k8s_cluster_id" {
  description = "Managed Kubernetes cluster ID (terraform output kubernetes.cluster_id)."
  type        = string
}

variable "k8s_namespace" {
  description = "Namespace of the application workloads."
  type        = string
  default     = "antifraud"
}

variable "postgresql_cluster_id" {
  description = "Managed PostgreSQL cluster ID (terraform output postgresql)."
  type        = string
}

variable "alb_id" {
  description = "Application Load Balancer ID (created by the ALB Ingress controller or terraform output edge)."
  type        = string
}

variable "log_retention" {
  description = "How long Cloud Logging keeps pod logs."
  type        = string
  default     = "72h"
}
