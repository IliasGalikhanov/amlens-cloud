variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" {
  type    = string
  default = null
}
variable "function_service_account_id" { type = string }
variable "trigger_service_account_id" { type = string }
variable "bucket_names" { type = map(string) }
variable "enable_execution_logs" { type = bool }
variable "settings" {
  type = object({
    runtime         = optional(string, "golang123")
    entrypoint      = optional(string, "index.Handler")
    memory_mb       = number
    timeout_seconds = number
    zip_path        = optional(string)
    object_package = optional(object({
      bucket = string
      key    = string
      sha256 = string
    }))
    dead_letter_queue_arn = string
    extra_environment     = optional(map(string), {})
    jwt_secret = object({
      id         = string
      version_id = string
      key        = optional(string, "JWT_SECRET")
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
    condition = try(
      startswith(var.settings.dead_letter_queue_arn, "yrn:yc:ymq:ru-central1:${var.folder_id}:") &&
      can(regex("^[A-Za-z0-9_-]{1,80}$", trimprefix(var.settings.dead_letter_queue_arn, "yrn:yc:ymq:ru-central1:${var.folder_id}:"))),
      false
    )
    error_message = "Supply the ARN of an existing standard Yandex Message Queue in the function folder."
  }

  validation {
    condition     = length(setintersection(toset(keys(var.settings.extra_environment)), toset(["JWT_SECRET", "IAM_TOKEN"]))) == 0
    error_message = "Supply JWT_SECRET through Lockbox and use the function identity for IAM authentication."
  }

  validation {
    condition = try(alltrue([
      for reference in [var.settings.jwt_secret.id, var.settings.jwt_secret.version_id, var.settings.jwt_secret.key] :
      length(trimspace(reference)) > 0
    ]), false)
    error_message = "Supply the Lockbox secret ID, version ID, and entry key shared with the services."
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
      var.settings.timeout_seconds >= 1 &&
      var.settings.memory_mb >= 128 &&
      var.settings.memory_mb % 128 == 0
    )
    error_message = "Supply one valid ZIP or a versioned object with SHA-256, a function runtime and entry point, and valid memory and timeout settings."
  }
}
