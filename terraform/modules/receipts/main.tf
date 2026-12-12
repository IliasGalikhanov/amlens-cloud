locals {
  environment = merge(var.settings.extra_environment, {
    TRANSACTIONS_URL = var.settings.transactions_url
    FOLDER_ID        = var.folder_id
    JWT_ISSUER       = var.settings.jwt_issuer
    PROCESSED_BUCKET = var.bucket_names["processed"]
  })

  package_hash = var.settings.zip_path == null ? var.settings.object_package.sha256 : filesha256(var.settings.zip_path)
}

resource "yandex_lockbox_secret_iam_member" "jwt" {
  secret_id = var.settings.jwt_secret.id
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
    id                   = var.settings.jwt_secret.id
    version_id           = var.settings.jwt_secret.version_id
    key                  = var.settings.jwt_secret.key
    environment_variable = "JWT_SECRET"
  }

  depends_on = [yandex_lockbox_secret_iam_member.jwt]
}

resource "yandex_resourcemanager_folder_iam_member" "trigger_invoke" {
  folder_id = var.folder_id
  role      = "functions.functionInvoker"
  member    = "serviceAccount:${var.trigger_service_account_id}"
}

resource "yandex_resourcemanager_folder_iam_member" "trigger_dlq" {
  folder_id = var.folder_id
  role      = "ymq.writer"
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
    update       = false
    delete       = false
    prefix       = var.settings.prefix
    suffix       = var.settings.suffix
  }

  dlq {
    queue_id           = var.settings.dead_letter_queue_arn
    service_account_id = var.trigger_service_account_id
  }

  lifecycle {
    precondition {
      condition     = split(":", var.settings.dead_letter_queue_arn)[4] == var.folder_id
      error_message = "Use a Yandex Message Queue in the function's folder for the receipt trigger dead-letter queue."
    }
  }

  depends_on = [yandex_resourcemanager_folder_iam_member.trigger_invoke, yandex_resourcemanager_folder_iam_member.trigger_dlq]
}
