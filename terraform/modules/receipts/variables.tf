variable "name" { type = string }
variable "folder_id" { type = string }
variable "network_id" { type = string }
variable "function_service_account_id" { type = string }
variable "trigger_service_account_id" { type = string }
variable "bucket_names" { type = map(string) }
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
    prefix                = optional(string, "receipts/")
    suffix                = optional(string)
    transactions_url      = string
    jwt_issuer            = optional(string, "antifraud")
    dead_letter_queue_arn = string
    extra_environment     = optional(map(string), {})
    jwt_secret = object({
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
      var.settings.prefix == "receipts/" &&
      var.settings.timeout_seconds >= 1 &&
      var.settings.memory_mb >= 128 &&
      var.settings.memory_mb % 128 == 0
    )
    error_message = "Supply one valid ZIP or an immutable object with SHA-256, the runtime and entry point, the receipts/ prefix, and valid memory and timeout settings."
  }

  validation {
    condition     = can(regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?/?$", var.settings.transactions_url))
    error_message = "Set transactions_url to the HTTPS origin of the transactions API, without credentials or a path."
  }

  validation {
    condition = (
      length(trimspace(var.settings.jwt_issuer)) > 0 &&
      alltrue([for field in values(var.settings.jwt_secret) : length(trimspace(field)) > 0]) &&
      !contains(keys(var.settings.extra_environment), "JWT_SECRET")
    )
    error_message = "Supply a nonempty JWT issuer and Lockbox secret ID, version ID, and entry key. Keep JWT_SECRET out of extra_environment."
  }

  validation {
    condition     = can(regex("^yrn:yc:ymq:[^:]+:[^:]+:[^:]+$", var.settings.dead_letter_queue_arn))
    error_message = "Set dead_letter_queue_arn to a Yandex Message Queue ARN."
  }
}
