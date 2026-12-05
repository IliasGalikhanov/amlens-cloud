variable "cloud_id" { type = string }
variable "folder_id" {
  type        = string
  description = "Dedicated state folder ID."
}
variable "dev_folder_id" { type = string }
variable "prod_folder_id" { type = string }
variable "terraform_account_id" {
  type        = string
  description = "ID of the pre-existing Terraform service account."
}
variable "state_bucket_name" { type = string }
variable "state_operator_members" {
  type    = set(string)
  default = []
}
