locals {
  bucket_config = {
    raw       = { name = var.bucket_names.raw, days = var.retention_days.raw }
    processed = { name = var.bucket_names.processed, days = var.retention_days.processed }
  }

  account_grants = merge({
    upload_signer = {
      bucket       = "raw"
      id           = var.signer_id
      storage_role = "storage.uploader"
      key_role     = "kms.keys.encrypterDecrypter"
    }
    }, var.enable_receipts ? {
    receipt_input = {
      bucket       = "raw"
      id           = var.function_id
      storage_role = "storage.viewer"
      key_role     = "kms.keys.decrypter"
    }
    receipt_output = {
      bucket       = "processed"
      id           = var.function_id
      storage_role = "storage.uploader"
      key_role     = "kms.keys.encrypter"
    }
  } : {})
}

resource "yandex_kms_symmetric_key" "bucket" {
  for_each = local.bucket_config

  name                = "${var.name}-${each.key}"
  folder_id           = var.folder_id
  default_algorithm   = "AES_256"
  rotation_period     = "8760h"
  deletion_protection = var.protect_keys
}

resource "yandex_storage_bucket" "data" {
  for_each = local.bucket_config

  bucket        = each.value.name
  folder_id     = var.folder_id
  force_destroy = false

  anonymous_access_flags {
    read        = false
    list        = false
    config_read = false
  }

  versioning {
    enabled = var.versioning
  }

  server_side_encryption_configuration {
    rule {
      apply_server_side_encryption_by_default {
        kms_master_key_id = yandex_kms_symmetric_key.bucket[each.key].id
        sse_algorithm     = "aws:kms"
      }
    }
  }

  lifecycle_rule {
    id                                     = "retention"
    enabled                                = true
    abort_incomplete_multipart_upload_days = 7

    expiration {
      days = each.value.days
    }

    dynamic "transition" {
      for_each = each.key == "processed" ? [30] : []
      content {
        days          = transition.value
        storage_class = "COLD"
      }
    }

    dynamic "noncurrent_version_expiration" {
      for_each = var.versioning ? [var.retention_days.versions] : []
      content {
        days = noncurrent_version_expiration.value
      }
    }
  }

  dynamic "cors_rule" {
    for_each = each.key == "raw" && length(var.cors_origins) > 0 ? [var.cors_origins] : []
    content {
      allowed_origins = cors_rule.value
      allowed_methods = ["PUT"]
      allowed_headers = ["content-type", "content-md5"]
      expose_headers  = ["ETag"]
      max_age_seconds = 300
    }
  }
}

resource "yandex_storage_bucket_iam_binding" "data" {
  for_each = local.account_grants

  bucket  = yandex_storage_bucket.data[each.value.bucket].bucket
  role    = each.value.storage_role
  members = ["serviceAccount:${each.value.id}"]
}

resource "yandex_kms_symmetric_key_iam_member" "data" {
  for_each = local.account_grants

  symmetric_key_id = yandex_kms_symmetric_key.bucket[each.value.bucket].id
  role             = each.value.key_role
  member           = "serviceAccount:${each.value.id}"
}
