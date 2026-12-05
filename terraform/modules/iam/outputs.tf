output "ids" {
  value      = { for key, account in yandex_iam_service_account.component : key => account.id }
  depends_on = [yandex_resourcemanager_folder_iam_member.component]
}
