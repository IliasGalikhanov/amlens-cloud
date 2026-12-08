variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" { type = string }
variable "security_group_id" { type = string }
variable "private_subnet_ids" { type = map(string) }
variable "host_zones" { type = set(string) }
variable "require_ha" { type = bool }
variable "deletion_protection" { type = bool }
variable "settings" {
  type = object({
    version                = string
    resource_preset_id     = string
    disk_type_id           = string
    disk_size_gib          = number
    backup_retention_days  = number
    backup_hour_utc        = number
    maintenance_day        = string
    maintenance_start_utc  = string
    owner_password_version = number
  })
}
variable "owner_password" {
  type      = string
  sensitive = true
  ephemeral = true
}
