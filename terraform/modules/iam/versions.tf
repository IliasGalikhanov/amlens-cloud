terraform {
  required_version = ">= 1.11.0, < 2.0.0"
  required_providers {
    yandex = {
      source  = "yandex-cloud/yandex"
      version = ">= 0.253.0, < 0.254.0"
    }
  }
}
