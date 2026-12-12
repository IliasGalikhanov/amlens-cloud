# Cloud defense runbook

Use the dev folder and synthetic inputs. Have the Terraform and S3 identities ready in the approved local session. If the state bucket does not exist, follow the [bootstrap process](../terraform/bootstrap/README.md) and obtain approval for resource creation first. Fill in the cloud and folder IDs, names, CIDRs and confirmed zones. Start with edge and receipts disabled so the infrastructure plan does not need a domain or function artifact.

## Format, initialize and validate

From the repository root:

```powershell
terraform fmt -check -recursive terraform
foreach ($root in @("terraform/bootstrap", "terraform/environments/dev", "terraform/environments/prod")) {
  terraform "-chdir=$root" init -backend=false -input=false
  if ($LASTEXITCODE -ne 0) { throw "Terraform init failed in $root" }
  terraform "-chdir=$root" validate
  if ($LASTEXITCODE -ne 0) { throw "Terraform validation failed in $root" }
}
node scripts/check-publication.mjs
```

## Configure remote state and generate the dev plan

In a fresh PowerShell 7 session, load `YC_TOKEN` or set `YC_SERVICE_ACCOUNT_KEY_FILE` to a protected file outside this repo. Inject S3 credentials for the state bucket through the secret workflow. Check that `TF_LOG` is unset and that `TF_WORKSPACE` is unset or `default`. Copy examples once, then edit the ignored files before initialization.

```powershell
Copy-Item terraform/environments/dev/backend.hcl.example terraform/environments/dev/backend.hcl
Copy-Item terraform/environments/dev/terraform.tfvars.example terraform/environments/dev/terraform.tfvars
# Edit the two copied files. Keep the key dev/terraform.tfstate.
$env:TF_VAR_pg_owner_password = Read-Host -Prompt "PostgreSQL owner password" -MaskInput
terraform -chdir=terraform/environments/dev init -reconfigure -input=false -backend-config=backend.hcl
if ($LASTEXITCODE -ne 0) { throw "Dev backend initialization failed" }
terraform -chdir=terraform/environments/dev plan -input=false -lock-timeout=5m -out=dev.tfplan *> terraform/environments/dev/dev.tfplan.log
if ($LASTEXITCODE -ne 0) { throw "Dev planning failed. Diagnose the protected local log privately." }
$plan = terraform -chdir=terraform/environments/dev show -json dev.tfplan | ConvertFrom-Json
$plan.resource_changes | ForEach-Object {
  [pscustomobject]@{ Address = $_.address; Actions = $_.change.actions -join "," }
} | Format-Table -AutoSize
Remove-Variable plan
```

Treat the plan and log as private artifacts. For review, inspect full details only in an approved private session and display only the action summary in the defense. Confirm the correct backend bucket, key and versioning without printing state or credentials. Show a post-apply version and demonstrate locking with a disposable key as described in the bootstrap documentation. Use `init -migrate-state` if dev already has local state to migrate, rather than reconfiguring and accidentally starting a separate history.

## Controlled change, review, approval and reversal

1. Start once an initial dev baseline has been provisioned under a separate explicit approval. On the baseline, create a fresh plan and confirm there are no unexplained changes.
2. Set `network_labels = { defense = "verified" }` in the ignored dev `terraform.tfvars`. Rerun the dev plan command. Expect one in-place update to the VPC label. Stop and investigate any unexpected resource creation, replacement or deletion.
3. Show the action summary and state key to the approver. Record the approval, target folder and commit or diff used for the plan. Use the exact reviewed plan and the same ephemeral input with an approved writer session:

   ```powershell
   terraform -chdir=terraform/environments/dev apply -input=false -lock-timeout=5m dev.tfplan
   ```

4. Verify the VPC label in **Virtual Private Cloud → Networks** in the dev folder. Check worker and database interfaces are private, the private route uses the managed NAT gateway, and database backup scheduling and IAM display expected settings. Confirm ALB listener, certificate and target health if configured. If DevOps has deployed the synthetic workload, verify both health endpoints and an approved synthetic smoke path.
5. Remove the defense label from the ignored dev variables, create and review a new reversal plan, and apply that plan after approval. Recheck the VPC label and an unchanged health response. Reverting a Terraform file and applying a reviewed plan reverses a configuration change. Restoring a historical state file is a separate incident procedure.
6. Remove the ephemeral password from the process environment when the approved change window closes. Store only sanitized evidence.

## Evidence to show

- Green format and validation output, the provider version, and repository publication verification.
- Object Storage bucket encryption, versioning, state key isolation and observed lock behavior.
- Redacted dev change plan, approval record, applied change, Yandex verification and reversal evidence.
- [Architecture diagram](cloud-architecture.md) with one ALB entry, private workloads and trust boundaries. Use the [IAM matrix](iam-matrix.md) to explain the workload identities.
- [FinOps comparison](finops.md) for 100, 1,000 and 10,000 active users, with dated source rates and dev/prod quantities.
- [Budget Alert evidence](budget-alert.md) from the billing owner.
- Workload evidence for Kubernetes, PostgreSQL failover or receipts only after the corresponding [owner handoffs](cloud-coordination.md) have passed their tests.
