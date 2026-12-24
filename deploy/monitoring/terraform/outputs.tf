output "dashboard_id" {
  value = yandex_monitoring_dashboard.antifraud.id
}

output "monium_project" {
  description = "Monium project of the folder, for ../logging/install-fluent-bit.sh."
  value       = "folder__${var.folder_id}"
}

output "fluent_bit_service_account_id" {
  description = "Service account of Fluent Bit, for ../logging/install-fluent-bit.sh."
  value       = yandex_iam_service_account.log_writer.id
}
