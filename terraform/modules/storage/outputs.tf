output "bucket_names" {
  value      = { for purpose, bucket in yandex_storage_bucket.data : purpose => bucket.bucket }
  depends_on = [yandex_storage_bucket_iam_binding.data, yandex_kms_symmetric_key_iam_member.data]
}
