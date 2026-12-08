variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" { type = string }
variable "security_group_id" { type = string }
variable "public_subnet_ids" { type = map(string) }
variable "zones" { type = set(string) }
variable "node_port" { type = number }
variable "production" { type = bool }
variable "enable_access_logs" { type = bool }
variable "settings" {
  type = object({
    domain                  = string
    client_cidrs            = set(string)
    dns_zone_id             = optional(string)
    existing_certificate_id = optional(string)
    allow_public_access     = optional(bool, false)
    request_timeout_seconds = optional(number, 210)
  })

  validation {
    condition = (
      can(regex("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\\.[a-z]{2,}$", var.settings.domain)) &&
      length(var.settings.client_cidrs) > 0 &&
      alltrue([for cidr in var.settings.client_cidrs : can(cidrnetmask(cidr))]) &&
      (var.settings.existing_certificate_id != null || var.settings.dns_zone_id != null) &&
      var.settings.request_timeout_seconds > 0
    )
    error_message = "Set an HTTPS hostname, IPv4 client CIDRs, a positive timeout, and either an existing certificate or a public Cloud DNS zone for issuance."
  }
}
