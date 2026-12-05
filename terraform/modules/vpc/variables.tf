variable "name" { type = string }
variable "folder_id" { type = string }
variable "labels" { type = map(string) }

variable "zones" {
  type = map(object({
    public_cidr  = string
    private_cidr = string
  }))
  validation {
    condition     = length(var.zones) >= 2
    error_message = "Configure at least two availability zones."
  }
}

variable "trusted_admin_cidrs" { type = set(string) }
variable "pod_cidr" { type = string }
variable "service_cidr" { type = string }
variable "ingress_node_port" { type = number }
variable "edge_client_cidrs" { type = set(string) }
variable "db_port" { type = number }
variable "enable_receipts" { type = bool }
variable "worker_https_cidrs" { type = set(string) }
