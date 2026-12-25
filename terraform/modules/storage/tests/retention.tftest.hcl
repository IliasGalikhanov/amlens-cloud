mock_provider "yandex" {}

variables {
  name            = "test"
  folder_id       = "test-folder"
  bucket_names    = { raw = "test-raw", processed = "test-processed" }
  retention_days  = { raw = 7, processed = 60, versions = 7 }
  versioning      = false
  protect_keys    = false
  signer_id       = "test-signer"
  function_id     = "test-function"
  enable_receipts = false
}

run "processed_only" {
  command = plan

  assert {
    condition = (
      length(yandex_storage_bucket.data["raw"].lifecycle_rule[0].transition) == 0 &&
      yandex_storage_bucket.data["raw"].lifecycle_rule[0].expiration[0].days == 7 &&
      one(yandex_storage_bucket.data["processed"].lifecycle_rule[0].transition).storage_class == "COLD" &&
      one(yandex_storage_bucket.data["processed"].lifecycle_rule[0].transition).days == 30 &&
      yandex_storage_bucket.data["processed"].lifecycle_rule[0].expiration[0].days == 60
    )
    error_message = "Only processed objects should transition to COLD on day 30."
  }
}

run "versioned_results" {
  command = plan
  variables {
    versioning     = true
    retention_days = { raw = 30, processed = 90, versions = 30 }
  }
  assert {
    condition = (
      one(yandex_storage_bucket.data["processed"].lifecycle_rule[0].transition).days == 30 &&
      one(yandex_storage_bucket.data["processed"].lifecycle_rule[0].noncurrent_version_expiration).days == 30 &&
      yandex_storage_bucket.data["processed"].lifecycle_rule[0].expiration[0].days == 90
    )
    error_message = "Preserve the expiration of current and noncurrent versions."
  }
}

run "reject_expiration_on_transition_day" {
  command = plan
  variables {
    retention_days = { raw = 7, processed = 30, versions = 7 }
  }
  expect_failures = [var.retention_days]
}
