locals {
  keys = var.settings.environment_names
  environment = merge(var.settings.extra_environment, {
    (local.keys.raw_bucket)       = var.bucket_names["raw"]
    (local.keys.processed_bucket) = var.bucket_names["processed"]
    (local.keys.pg_host)          = var.pg_host
    (local.keys.pg_port)          = tostring(var.pg_port)
    (local.keys.pg_database)      = var.pg_database
    (local.keys.pg_user)          = var.settings.pg_user
    (local.keys.pg_sslmode)       = "verify-full"
  }, var.settings.use_vision ? { (local.keys.vision_folder) = var.folder_id } : {})

  package_hash = var.settings.zip_path == null ? var.settings.object_package.sha256 : filesha256(var.settings.zip_path)
}

resource "yandex_lockbox_secret_iam_member" "password" {
  secret_id = var.settings.pg_password_secret.id
  role      = "lockbox.payloadViewer"
  member    = "serviceAccount:${var.function_service_account_id}"
}

resource "yandex_function" "main" {
  name               = var.name
  folder_id          = var.folder_id
  runtime            = var.settings.runtime
  entrypoint         = var.settings.entrypoint
  memory             = var.settings.memory_mb
  execution_timeout  = tostring(var.settings.timeout_seconds)
  service_account_id = var.function_service_account_id
  environment        = local.environment
  user_hash = sha256(jsonencode({
    package_hash = local.package_hash
    settings     = var.settings
    environment  = local.environment
    network      = var.network_id
    account      = var.function_service_account_id
    logging      = var.enable_execution_logs
  }))

  connectivity {
    network_id = var.network_id
  }

  log_options {
    disabled = !var.enable_execution_logs
  }

  dynamic "content" {
    for_each = var.settings.zip_path[*]
    content {
      zip_filename = content.value
    }
  }

  dynamic "package" {
    for_each = var.settings.object_package[*]
    content {
      bucket_name = package.value.bucket
      object_name = package.value.key
      sha_256     = package.value.sha256
    }
  }

  secrets {
    id                   = var.settings.pg_password_secret.id
    version_id           = var.settings.pg_password_secret.version_id
    key                  = var.settings.pg_password_secret.key
    environment_variable = local.keys.pg_password
  }

  lifecycle {
    precondition {
      condition     = !contains(keys(local.environment), local.keys.pg_password)
      error_message = "The PostgreSQL password environment variable must be supplied only through Lockbox."
    }
  }

  depends_on = [yandex_lockbox_secret_iam_member.password]
}

resource "yandex_resourcemanager_folder_iam_member" "trigger_invoke" {
  folder_id = var.folder_id
  role      = "functions.functionInvoker"
  member    = "serviceAccount:${var.trigger_service_account_id}"
}

resource "yandex_function_trigger" "object_created" {
  name      = "${var.name}-uploads"
  folder_id = var.folder_id

  function {
    id                 = yandex_function.main.id
    service_account_id = var.trigger_service_account_id
    retry_attempts     = "3"
    retry_interval     = "10"
  }

  object_storage {
    bucket_id    = var.bucket_names["raw"]
    batch_cutoff = "1"
    batch_size   = "1"
    create       = true
    prefix       = var.settings.prefix
    suffix       = var.settings.suffix
  }

  depends_on = [yandex_resourcemanager_folder_iam_member.trigger_invoke]
}
