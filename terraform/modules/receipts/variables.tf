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
      pg_host     = optional(string, "PGHOST")
      pg_port     = optional(string, "PGPORT")
      pg_database = optional(string, "PGDATABASE")
      pg_user     = optional(string, "PGUSER")
      pg_sslmode  = optional(string, "PGSSLMODE")
      pg_password = optional(string, "PGPASSWORD")
    }), {})
    extra_environment = optional(map(string), {})
    pg_password_secret = object({
      id         = string
      version_id = string
      key        = string
    })
  })

  validation {
    condition = can(regex(
      "^https://[A-Za-z0-9-]+([.][A-Za-z0-9-]+)+(:[0-9]{1,5})?/?$",
      var.settings.extra_environment["TRANSACTIONS_URL"]
    ))
    error_message = "Set TRANSACTIONS_URL in extra_environment to the HTTPS origin serving the receipt result API."
  }

  validation {
    condition     = try(length(trimspace(lookup(var.settings.extra_environment, "JWT_ISSUER", "antifraud"))) > 0, false)
    error_message = "JWT_ISSUER must match the services and cannot be empty."
  }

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
