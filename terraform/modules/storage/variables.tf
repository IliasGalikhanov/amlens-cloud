variable "name" { type = string }
variable "folder_id" { type = string }
variable "bucket_names" {
  type = object({
    raw       = string
    processed = string
  })

  validation {
    condition = (
      var.bucket_names.raw != var.bucket_names.processed &&
      alltrue([for name in values(var.bucket_names) : can(regex("^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$", name))])
    )
    error_message = "Use distinct, globally available S3 bucket names of 3 to 63 lowercase letters, digits and hyphens."
  }
}

variable "retention_days" {
  type = object({
    raw       = number
    processed = number
    versions  = number
  })

  validation {
    condition     = var.retention_days.processed > 30
    error_message = "Set retention_days.processed above 30 so results survive the day-30 COLD transition."
  }
}
variable "versioning" { type = bool }
variable "protect_keys" { type = bool }
variable "cors_origins" {
  type    = set(string)
  default = []

  validation {
    condition     = alltrue([for origin in var.cors_origins : can(regex("^https://[^/*]+$", origin))])
    error_message = "CORS origins must be exact HTTPS origins."
  }
}
variable "signer_id" { type = string }
variable "function_id" { type = string }
variable "enable_receipts" { type = bool }
