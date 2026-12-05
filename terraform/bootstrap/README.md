# Remote state bootstrap

This root initially uses local state. It creates one dedicated private state bucket with object versioning and KMS encryption, protects the bucket and key from destruction, and grants the deployment identity access by folder and to the state bucket and key. It expects dedicated folder IDs and a Terraform service account ID. An authorized cloud operator can create the initial identity with `yc iam service-account create --name amlens-terraform --folder-id <state-folder-id>` after approval. The operator must be able to set IAM in all three folders and create and configure storage and KMS in the state folder.

## Initial bootstrap

1. Copy `terraform.tfvars.example` to `terraform.tfvars` and fill in the real IDs and bucket name. Use an administrator's short-lived provider credential for this root. Include authorized state operators in `state_operator_members` when they need object access in addition to the Terraform account.
2. Run `terraform -chdir=terraform/bootstrap init -input=false` using the original local configuration. Review a saved bootstrap plan in a private session. Apply the approved plan only after approval, then confirm the bucket, versioning, encryption and access grants.
3. Issue the approved Terraform session's S3 credentials through IAM in the approved secret workflow. Prefer ephemeral S3 access keys and supply their session token if used. If your workflow uses a static access key, escrow it in the secret store, rotate it, and keep its value out of Terraform state. Creating a static key through the provider would record the secret in Terraform state. [Yandex S3 authentication](https://yandex.cloud/en/docs/storage/s3/#authentication) · [Ephemeral access keys](https://yandex.cloud/en/docs/iam/concepts/authorization/ephemeral-access-keys)
4. Keep an encrypted backup of the original local state in the approved state recovery location. Verify the remote bootstrap key is unused, stop all bootstrap writers, then run the migration from the repository root. Fill in the real bucket name in the copied backend file before initialization.

```powershell
Copy-Item terraform/bootstrap/backend.tf.example terraform/bootstrap/backend_override.tf
Copy-Item terraform/bootstrap/backend.hcl.example terraform/bootstrap/backend.hcl
terraform -chdir=terraform/bootstrap init -migrate-state -backend-config=backend.hcl
terraform -chdir=terraform/bootstrap state list
```

5. Confirm the list contains the expected resources and the bucket contains a versioned `bootstrap/terraform.tfstate` object. Archive the local state and any backups in the approved encrypted recovery location and remove redundant working copies using your organization’s secure procedure. On a new checkout, recreate `backend_override.tf` and use `init -reconfigure -backend-config=backend.hcl` once the state is remote. Keep bootstrap changes under the operator identity with appropriate bootstrap resource permissions.

| Root | State key |
|---|---|
| Bootstrap | `bootstrap/terraform.tfstate` |
| Dev | `dev/terraform.tfstate` |
| Prod | `prod/terraform.tfstate` |

Use the default Terraform workspace for each root. The bootstrap bucket is a shared operator trust boundary. The Terraform identity can access all three keys and their lock objects. Dev and prod keys and folders isolate deployments against accidental mix-ups. If independent administrator access is required, use separate state buckets and deployer identities.

## Locking and recovery

The S3 backend is configured with `use_lockfile = true`. Terraform uses a conditional S3 put on `<state-key>.tflock`. Yandex documents conditional writes with `If-None-Match: *`. Terraform formally tests its S3 backend with Amazon S3, so verify the lock end to end against the actual Yandex bucket before relying on it. Use a disposable state key and disposable configuration with only the built-in `terraform_data` resource for this check. Hold a lock in one authorized session, then confirm a second session waits or times out. Confirm Terraform can release the lock and the second session can acquire it afterward. This live test remains pending.

Serialize all changes per state key through a deployment queue or a single named operator and keep that procedure in place if lock behavior cannot be verified. Run with `-lock-timeout=5m`. Recheck state and regenerate a stale plan. Before force-unlocking, identify the active writer and confirm it exited. Restore a previous S3 object version only after stopping all writers, comparing lineage and serial securely, and checking actual cloud resources. The state does not reverse infrastructure changes.

[Terraform S3 backend permissions](https://developer.hashicorp.com/terraform/language/backend/s3) · [Yandex conditional writes](https://yandex.cloud/en/docs/storage/s3/api-ref/object/upload) · [Yandex remote state](https://yandex.cloud/en/docs/terraform/tutorials/terraform-state-storage)
