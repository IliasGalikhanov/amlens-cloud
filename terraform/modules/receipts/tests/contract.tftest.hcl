mock_provider "yandex" {}

variables {
  name                        = "receipt-ocr-test"
  folder_id                   = "placeholder-folder"
  function_service_account_id = "placeholder-function-account"
  trigger_service_account_id  = "placeholder-trigger-account"
  bucket_names                = { raw = "placeholder-raw", processed = "placeholder-processed" }
  enable_execution_logs       = false
  settings = {
    memory_mb             = 256
    timeout_seconds       = 30
    dead_letter_queue_arn = "yrn:yc:ymq:ru-central1:placeholder-folder:receipt-failures"
    jwt_secret = {
      id         = "placeholder-jwt-secret"
      version_id = "placeholder-jwt-version"
    }
    object_package = {
      bucket = "placeholder-package"
      key    = "receipt-ocr/v1.zip"
      sha256 = "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
    }
    extra_environment = {
      TRANSACTIONS_URL = "https://transactions.example.test"
      FOLDER_ID        = "ignored-override"
      PROCESSED_BUCKET = "ignored-bucket"
    }
  }
}

run "plan_public_ocr_contract" {
  command = plan

  assert {
    condition = (
      yandex_function.main.runtime == "golang123" &&
      yandex_function.main.entrypoint == "index.Handler" &&
      length(yandex_function.main.connectivity) == 0 &&
      tomap(yandex_function.main.environment) == tomap({
        FOLDER_ID        = var.folder_id
        JWT_ISSUER       = "antifraud"
        PROCESSED_BUCKET = var.bucket_names.processed
        TRANSACTIONS_URL = var.settings.extra_environment.TRANSACTIONS_URL
      })
    )
    error_message = "The isolated function must receive exactly the managed non-secret OCR variables and the Go handler."
  }

  assert {
    condition = (
      yandex_function.main.secrets[0].environment_variable == "JWT_SECRET" &&
      yandex_function.main.secrets[0].id == var.settings.jwt_secret.id &&
      yandex_function.main.secrets[0].version_id == var.settings.jwt_secret.version_id &&
      yandex_function.main.secrets[0].key == "JWT_SECRET" &&
      yandex_lockbox_secret_iam_member.jwt.secret_id == var.settings.jwt_secret.id &&
      yandex_lockbox_secret_iam_member.jwt.role == "lockbox.payloadViewer" &&
      yandex_lockbox_secret_iam_member.jwt.member == "serviceAccount:${var.function_service_account_id}"
    )
    error_message = "The runtime identity needs access to the exact Lockbox secret supplying JWT_SECRET."
  }

  assert {
    condition = (
      yandex_function_trigger.object_created.object_storage[0].bucket_id == var.bucket_names.raw &&
      yandex_function_trigger.object_created.object_storage[0].create &&
      !yandex_function_trigger.object_created.object_storage[0].update &&
      !yandex_function_trigger.object_created.object_storage[0].delete &&
      yandex_function_trigger.object_created.object_storage[0].prefix == "receipts/" &&
      yandex_function_trigger.object_created.function[0].retry_attempts == "3" &&
      yandex_function_trigger.object_created.function[0].retry_interval == "10" &&
      yandex_function_trigger.object_created.function[0].service_account_id == var.trigger_service_account_id &&
      yandex_function_trigger.object_created.dlq[0].queue_id == var.settings.dead_letter_queue_arn &&
      yandex_function_trigger.object_created.dlq[0].service_account_id == var.trigger_service_account_id &&
      yandex_resourcemanager_folder_iam_member.trigger_dlq.role == "ymq.writer" &&
      yandex_resourcemanager_folder_iam_member.trigger_dlq.member == "serviceAccount:${var.trigger_service_account_id}" &&
      yandex_resourcemanager_folder_iam_member.trigger_invoke.role == "functions.functionInvoker"
    )
    error_message = "Only raw receipt creates should trigger retries and DLQ delivery with the trigger identity."
  }
}

run "plan_private_ocr_callback" {
  command = plan
  variables {
    network_id = "placeholder-network"
    settings = merge(var.settings, {
      extra_environment = {
        TRANSACTIONS_URL = "https://transactions.internal.example.test"
        JWT_ISSUER       = "custom-service-issuer"
      }
    })
  }

  assert {
    condition = (
      yandex_function.main.connectivity[0].network_id == var.network_id &&
      yandex_function.main.environment["TRANSACTIONS_URL"] == var.settings.extra_environment.TRANSACTIONS_URL &&
      yandex_function.main.environment["JWT_ISSUER"] == "custom-service-issuer"
    )
    error_message = "The private function must use the supplied VPC and the configured callback origin and issuer."
  }
}

run "reject_missing_callback" {
  command = plan
  variables {
    settings = merge(var.settings, { extra_environment = {} })
  }
  expect_failures = [var.settings]
}

run "reject_plaintext_jwt" {
  command = plan
  variables {
    settings = merge(var.settings, {
      extra_environment = merge(var.settings.extra_environment, { JWT_SECRET = "synthetic-rejected-value" })
    })
  }
  expect_failures = [var.settings]
}

run "reject_fifo_dlq" {
  command = plan
  variables {
    settings = merge(var.settings, { dead_letter_queue_arn = "${var.settings.dead_letter_queue_arn}.fifo" })
  }
  expect_failures = [var.settings]
}
