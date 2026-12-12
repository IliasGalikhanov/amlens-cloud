# Log group for pod stdout (JSON lines from the services). Fluent Bit in
# the cluster ships logs here, see ../logging/fluent-bit-values.yaml.
resource "yandex_logging_group" "pods" {
  name             = "${var.name}-pods"
  folder_id        = var.folder_id
  retention_period = var.log_retention
  description      = "stdout of antifraud pods (accounts, transactions, scoring)"
}

# Service account that Fluent Bit uses: least privilege, only the two
# roles the Yandex Fluent Bit plugin documents (logging.writer, monitoring.editor).
resource "yandex_iam_service_account" "log_writer" {
  name        = "${var.name}-fluent-bit"
  folder_id   = var.folder_id
  description = "Fluent Bit in Kubernetes writes pod logs to Cloud Logging"
}

resource "yandex_resourcemanager_folder_iam_member" "log_writer" {
  for_each  = toset(["logging.writer", "monitoring.editor"])
  folder_id = var.folder_id
  role      = each.value
  member    = "serviceAccount:${yandex_iam_service_account.log_writer.id}"
}
