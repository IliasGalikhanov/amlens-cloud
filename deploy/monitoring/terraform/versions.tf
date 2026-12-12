terraform {
  required_version = ">= 1.11.0, < 2.0.0"
  required_providers {
    yandex = {
      source = "yandex-cloud/yandex"
      # Same provider line as the main infrastructure in terraform/.
      version = ">= 0.253.0, < 0.254.0"
    }
  }
}

provider "yandex" {
  folder_id = var.folder_id
}
