locals {
  terraform_member = "serviceAccount:${var.terraform_account_id}"
  state_members    = setunion(var.state_operator_members, toset([local.terraform_member]))

  deployment_roles = toset([
    "resource-manager.admin",
    "iam.serviceAccounts.admin",
    "iam.workloadIdentityFederations.admin",
    "vpc.admin",
    "vpc.gateways.editor",
    "vpc.gateways.user",
    "k8s.editor",
    "container-registry.admin",
    "managed-postgresql.editor",
    "storage.admin",
    "kms.admin",
    "kms.keys.encrypterDecrypter",
    "alb.editor",
    "certificate-manager.editor",
    "certificate-manager.certificates.downloader",
    "dns.editor",
    "functions.editor",
    "lockbox.admin",
  ])

  environment_grants = {
    for pair in setproduct(toset(["dev", "prod"]), local.deployment_roles) :
    "${pair[0]}-${pair[1]}" => {
      folder_id = pair[0] == "dev" ? var.dev_folder_id : var.prod_folder_id
      role      = pair[1]
    }
  }
}

resource "yandex_resourcemanager_folder_iam_member" "deployer" {
  for_each = local.environment_grants

  folder_id = each.value.folder_id
  role      = each.value.role
  member    = local.terraform_member
}

resource "yandex_kms_symmetric_key" "state" {
  name                = "amlens-terraform-state"
  folder_id           = var.folder_id
  default_algorithm   = "AES_256"
  rotation_period     = "8760h"
  deletion_protection = true

  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = length(toset([var.folder_id, var.dev_folder_id, var.prod_folder_id])) == 3
      error_message = "Supply separate state, dev and prod folders."
    }
  }
}

resource "yandex_kms_symmetric_key_iam_member" "state_users" {
  for_each = local.state_members

  symmetric_key_id = yandex_kms_symmetric_key.state.id
  role             = "kms.keys.encrypterDecrypter"
  member           = each.key
}

resource "yandex_storage_bucket" "state" {
  bucket        = var.state_bucket_name
  folder_id     = var.folder_id
  force_destroy = false

  anonymous_access_flags {
    read        = false
    list        = false
    config_read = false
  }

  versioning {
    enabled = true
  }

  server_side_encryption_configuration {
    rule {
      apply_server_side_encryption_by_default {
        kms_master_key_id = yandex_kms_symmetric_key.state.id
        sse_algorithm     = "aws:kms"
      }
    }
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "yandex_storage_bucket_iam_binding" "state_users" {
  bucket  = yandex_storage_bucket.state.bucket
  role    = "storage.editor"
  members = local.state_members
}
