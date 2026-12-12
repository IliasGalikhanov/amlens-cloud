variable "name" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,21}[a-z0-9]$", var.name))
    error_message = "Use a 3 to 23 character lowercase resource name prefix."
  }
}
variable "folder_id" { type = string }
variable "network_labels" {
  type    = map(string)
  default = {}
}
variable "zones" {
  nullable = false
  type = map(object({
    public_cidr  = string
    private_cidr = string
  }))

  validation {
    condition     = var.receipts == null || length(setsubtract(local.receipt_vpc_zones, toset(keys(var.zones)))) == 0
    error_message = "Receipts require VPC subnets in every Russia-region availability zone. Missing: ${join(", ", sort(tolist(setsubtract(local.receipt_vpc_zones, toset(keys(var.zones))))))}."
  }
}
variable "placement" {
  type = object({
    masters  = set(string)
    workers  = set(string)
    database = set(string)
    alb      = set(string)
  })
}
variable "trusted_admin_cidrs" {
  type    = set(string)
  default = []
  validation {
    condition = alltrue([
      for cidr in var.trusted_admin_cidrs :
      can(cidrnetmask(cidr)) && try(tonumber(split("/", cidr)[1]) >= 8, false)
    ])
    error_message = "Specify trusted IPv4 administration CIDRs of /8 or narrower."
  }
}
variable "worker_https_cidrs" {
  type    = set(string)
  default = ["0.0.0.0/0"]
  validation {
    condition     = length(var.worker_https_cidrs) > 0 && alltrue([for cidr in var.worker_https_cidrs : can(cidrnetmask(cidr))])
    error_message = "Provide IPv4 HTTPS egress CIDRs for registry and required cloud APIs."
  }
}
variable "pod_cidr" { type = string }
variable "service_cidr" { type = string }
variable "release_channel" {
  type    = string
  default = "STABLE"
  validation {
    condition     = contains(["RAPID", "REGULAR", "STABLE"], var.release_channel)
    error_message = "Use a supported Kubernetes release channel."
  }
}
variable "kubernetes_version" {
  type    = string
  default = null
}
variable "ingress_node_port" {
  type    = number
  default = 30808
  validation {
    condition     = var.ingress_node_port >= 30000 && var.ingress_node_port <= 32767 && var.ingress_node_port != 30080
    error_message = "Use a Kubernetes NodePort in 30000–32767 other than ALB infrastructure port 30080."
  }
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
}
variable "database" {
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
variable "pg_owner_password" {
  type      = string
  sensitive = true
  ephemeral = true
  validation {
    condition     = length(var.pg_owner_password) >= 16
    error_message = "The PostgreSQL owner password must contain at least 16 characters."
  }
}
variable "bucket_names" {
  type = object({
    raw       = string
    processed = string
  })
}
variable "retention_days" {
  type = object({
    raw       = number
    processed = number
    versions  = number
  })
}
variable "cors_origins" {
  type    = set(string)
  default = []
}
variable "enable_legacy_service_logs" {
  type        = bool
  default     = false
  description = "Enable legacy native Cloud Logging only if the billing account already supports it."
}
variable "edge" {
  type = object({
    domain                  = string
    client_cidrs            = set(string)
    dns_zone_id             = optional(string)
    existing_certificate_id = optional(string)
    allow_public_access     = optional(bool, false)
    request_timeout_seconds = optional(number, 210)
  })
  default = null
}
variable "receipts" {
  type = object({
    runtime         = string
    entrypoint      = string
    memory_mb       = number
    timeout_seconds = number
    zip_path        = optional(string)
    object_package = optional(object({
      bucket = string
      key    = string
      sha256 = string
    }))
    prefix     = optional(string, "receipts/")
    suffix     = optional(string)
    use_vision = optional(bool, false)
    pg_user    = string
    environment_names = optional(object({
      raw_bucket       = optional(string, "RAW_UPLOADS_BUCKET")
      processed_bucket = optional(string, "PROCESSED_DATA_BUCKET")
      pg_host          = optional(string, "PGHOST")
      pg_port          = optional(string, "PGPORT")
      pg_database      = optional(string, "PGDATABASE")
      pg_user          = optional(string, "PGUSER")
      pg_sslmode       = optional(string, "PGSSLMODE")
      vision_folder    = optional(string, "VISION_FOLDER_ID")
      pg_password      = optional(string, "PGPASSWORD")
    }), {})
    extra_environment = optional(map(string), {})
    pg_password_secret = object({
      id         = string
      version_id = string
      key        = string
    })
  })
  default = null
}
variable "production" { type = bool }
