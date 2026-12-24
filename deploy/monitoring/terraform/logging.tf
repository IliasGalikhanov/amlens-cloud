# Account that Fluent Bit uses to write pod logs to Monium Logs, see
# ../logging. It can only write logs. Its API key is created by
# ../logging/install-fluent-bit.sh, so the key never gets into the state.
resource "yandex_iam_service_account" "log_writer" {
  name        = "${var.name}-fluent-bit"
  folder_id   = var.folder_id
  description = "Fluent Bit in Kubernetes writes pod logs to Monium"
}

resource "yandex_resourcemanager_folder_iam_member" "log_writer" {
  folder_id = var.folder_id
  role      = "monium.logs.writer"
  member    = "serviceAccount:${yandex_iam_service_account.log_writer.id}"
}
