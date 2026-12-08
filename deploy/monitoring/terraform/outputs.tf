output "dashboard_id" {
  value = yandex_monitoring_dashboard.antifraud.id
}

output "log_group_id" {
  description = "Put into ../logging/fluent-bit-values.yaml (loggingGroupId)."
  value       = yandex_logging_group.pods.id
}

output "fluent_bit_service_account_id" {
  description = "Create its authorized key: yc iam key create --service-account-id <id> -o key.json"
  value       = yandex_iam_service_account.log_writer.id
}
