output "state_bucket" { value = yandex_storage_bucket.state.bucket }
output "terraform_service_account_id" { value = var.terraform_account_id }
output "state_keys" {
  value = {
    bootstrap = "bootstrap/terraform.tfstate"
    dev       = "dev/terraform.tfstate"
    prod      = "prod/terraform.tfstate"
  }
}
