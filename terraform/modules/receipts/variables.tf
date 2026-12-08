variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" { type = string }
variable "function_service_account_id" { type = string }
variable "trigger_service_account_id" { type = string }
variable "bucket_names" { type = map(string) }
variable "pg_host" { type = string }
variable "pg_port" { type = number }
variable "pg_database" { type = string }
variable "enable_execution_logs" { type = bool }
variable "settings" {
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

  validation {
    condition = (
      (var.settings.zip_path == null ? var.settings.object_package != null : var.settings.object_package == null) &&
      (var.settings.zip_path == null ? can(regex("^[a-fA-F0-9]{64}$", var.settings.object_package.sha256)) : can(filesha256(var.settings.zip_path))) &&
      length(trimspace(var.settings.runtime)) > 0 &&
      length(trimspace(var.settings.entrypoint)) > 0 &&
      length(trimspace(var.settings.prefix)) > 0 &&
      length(trimspace(var.settings.pg_user)) > 0 &&
      var.settings.pg_user != "amlens_owner" &&
      var.settings.timeout_seconds >= 1 &&
      var.settings.memory_mb >= 128 &&
      var.settings.memory_mb % 128 == 0
    )
    error_message = "Supply one valid ZIP or a versioned object with SHA-256, the function runtime and entry point, a receipt prefix, and a separate least-privilege database user."
  }
}
