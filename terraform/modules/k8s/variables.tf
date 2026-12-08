variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" { type = string }
variable "private_subnet_ids" { type = map(string) }
variable "cluster_security_group_ids" { type = list(string) }
variable "worker_security_group_ids" { type = list(string) }
variable "control_service_account_id" { type = string }
variable "node_service_account_id" { type = string }
variable "ci_service_account_id" { type = string }
variable "master_zones" { type = set(string) }
variable "worker_zones" { type = set(string) }
variable "pod_cidr" { type = string }
variable "service_cidr" { type = string }
variable "release_channel" { type = string }
variable "kubernetes_version" {
  type    = string
  default = null
}
variable "worker" {
  type = object({
    platform_id   = string
    cores         = number
    memory_gib    = number
    boot_disk_gib = number
    fixed_size    = optional(number)
    autoscaling = optional(object({
      min     = number
      max     = number
      initial = number
    }))
  })

  validation {
    condition = var.worker.autoscaling == null ? (
      var.worker.fixed_size != null && coalesce(var.worker.fixed_size, 0) >= 1
      ) : (
      var.worker.fixed_size == null &&
      var.worker.autoscaling.min >= 1 &&
      var.worker.autoscaling.min <= var.worker.autoscaling.initial &&
      var.worker.autoscaling.initial <= var.worker.autoscaling.max
    )
    error_message = "Choose fixed_size >= 1 or autoscaling with 1 <= min <= initial <= max."
  }
}
variable "maintenance_day" { type = string }
variable "master_logging" { type = bool }
variable "enable_workload_identity" { type = bool }
